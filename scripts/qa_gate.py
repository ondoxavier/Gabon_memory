#!/usr/bin/env python3
"""Contrôle qualité avant la mise en production (environnement teste déployé).

Chaque contrôle est bloquant ; le rapport (Markdown) va aussi dans le résumé GitHub :

1. API : santé, mode vocal Live.
2. Web : accueil et connexion répondent, fiche de l'APK publiée.
3. APK : le fichier servi est celui annoncé (taille et empreinte SHA-256), type Android.
4. Règles voix (scripts/check_voice_rules.py) : trafic marqué « test », compté à part,
   mis en cache et plafonné par l'API ; code 3 (plafond atteint) = « non vérifié ».
5. Réactivité du Live : délai entre une question et le premier son d'Ayem, médiane de
   trois questions, sous `QA_LIVE_MAX_SECONDS` (4 s par défaut ; mesuré le 14 oct. 2026
   à 1,6–2,3 s une fois la réflexion du modèle désactivée).

Usage :
    ASSISTANT_API_KEY=… SESSION_SECRET=… python scripts/qa_gate.py \\
        --api https://api-production-c0fd.up.railway.app --web https://<déploiement teste>
Code de sortie : 0 si tout passe, 1 sinon.
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import hashlib
import hmac
import json
import os
import statistics
import subprocess
import sys
import time
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
QUESTIONS = ("Quel est mon solde ?", "Combien coûte un retrait ?", "Comment payer une facture ?")


class Gate:
    def __init__(self) -> None:
        self.rows: list[tuple[str, bool, str]] = []

    def add(self, name: str, ok: bool, detail: str) -> None:
        self.rows.append((name, ok, detail))
        print(f"[{'OK   ' if ok else 'ÉCHEC'}] {name} : {detail}", flush=True)

    @property
    def passed(self) -> bool:
        return all(ok for _, ok, _ in self.rows)

    def markdown(self) -> str:
        lines = ["### Contrôle qualité avant production", "", "| Contrôle | Résultat | Détail |", "|---|---|---|"]
        lines += [f"| {n} | {'✅' if ok else '❌'} | {d} |" for n, ok, d in self.rows]
        lines += ["", "**Passage en production autorisé.**" if self.passed else "**Passage en production bloqué.**"]
        return "\n".join(lines)


def check_api(gate: Gate, client: httpx.Client, api: str) -> None:
    try:
        r = client.get(f"{api}/api/health/")
        d = r.json()
        gate.add("API en ligne", r.status_code == 200 and d.get("status") == "ok", f"HTTP {r.status_code}, mode vocal {d.get('voice_mode')}")
    except Exception as exc:  # noqa: BLE001
        gate.add("API en ligne", False, f"injoignable ({type(exc).__name__})")


def check_web(gate: Gate, client: httpx.Client, web: str) -> dict | None:
    for path, label in (("/", "Accueil web"), ("/auth?mode=login", "Connexion web")):
        try:
            r = client.get(f"{web}{path}")
            gate.add(label, r.status_code == 200, f"HTTP {r.status_code}")
        except Exception as exc:  # noqa: BLE001
            gate.add(label, False, f"injoignable ({type(exc).__name__})")
    try:
        r = client.get(f"{web}/download/moov-assist.json")
        info = r.json() if r.status_code == 200 else None
        gate.add("Fiche de l'APK publiée", bool(info and info.get("file")), f"HTTP {r.status_code}, version {(info or {}).get('version')}")
        return info
    except Exception as exc:  # noqa: BLE001
        gate.add("Fiche de l'APK publiée", False, f"illisible ({type(exc).__name__})")
        return None


def check_apk(gate: Gate, client: httpx.Client, web: str, info: dict | None) -> None:
    if not info:
        gate.add("APK servi intègre", False, "pas de fiche")
        return
    r = client.get(f"{web}{info['file']}")
    digest = hashlib.sha256(r.content).hexdigest()
    ok = (
        r.status_code == 200
        and len(r.content) == int(info.get("bytes", -1))
        and digest == info.get("sha256")
        and r.headers.get("content-type", "").startswith("application/vnd.android.package-archive")
    )
    gate.add("APK servi intègre", ok, f"{len(r.content) // 1048576} Mo, empreinte {'identique' if digest == info.get('sha256') else 'DIFFÉRENTE'}, type {r.headers.get('content-type')}")


def check_voice_rules(gate: Gate, api: str) -> None:
    proc = subprocess.run(
        [sys.executable, str(ROOT / "api" / "scripts" / "check_voice_rules.py"), "--api", api],
        capture_output=True, text=True, timeout=1500,
    )
    tail = [line for line in proc.stdout.splitlines() if line.strip()][-1:] or ["(aucune sortie)"]
    if proc.returncode == 3:
        gate.add("Règles voix", False, "non vérifié : plafond quotidien des tests atteint (espace super administrateur)")
    else:
        gate.add("Règles voix", proc.returncode == 0, tail[0])
    print(proc.stdout[-4000:])


def _live_token(secret: str) -> str:
    def b64(b: bytes) -> str:
        return base64.urlsafe_b64encode(b).rstrip(b"=").decode()

    now = int(time.time())
    head = b64(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    body = b64(json.dumps({"iss": "moov-assist", "aud": "moov-money", "sub": "ci-qa", "scope": "assistant:live",
                           "usage": "test", "iat": now, "exp": now + 300}).encode())
    sig = b64(hmac.new(secret.encode(), f"{head}.{body}".encode(), hashlib.sha256).digest())
    return f"{head}.{body}.{sig}"


async def _first_audio_delays(api: str, secret: str) -> list[float]:
    import websockets

    url = api.replace("https://", "wss://").replace("http://", "ws://") + f"/ws/live?language=fr&access_token={_live_token(secret)}"
    delays: list[float] = []
    async with websockets.connect(url, max_size=None) as ws:
        await ws.send(json.dumps({"type": "start", "language": "fr", "userId": "ci-qa"}))
        deadline = time.monotonic() + 15
        while time.monotonic() < deadline:
            m = json.loads(await asyncio.wait_for(ws.recv(), 15))
            if m.get("type") == "ready":
                break
            if m.get("type") == "error":
                raise RuntimeError(m.get("message") or "erreur Live")
        for question in QUESTIONS:
            sent = time.monotonic()
            await ws.send(json.dumps({"type": "text", "text": question}))
            first = None
            while time.monotonic() - sent < 30:
                m = json.loads(await asyncio.wait_for(ws.recv(), 30))
                if m.get("type") == "audio" and first is None:
                    first = time.monotonic() - sent
                if m.get("type") == "turn_complete" and first is not None:
                    break
                if m.get("type") == "error":
                    raise RuntimeError(m.get("message") or "erreur Live")
            delays.append(first if first is not None else 30.0)
    return delays


def check_live_latency(gate: Gate, api: str, secret: str) -> None:
    limit = float(os.getenv("QA_LIVE_MAX_SECONDS", "4"))
    delays: list[float] = []
    failure = ""
    for _attempt in range(2):  # une coupure réseau isolée ne bloque pas la mise en production
        try:
            delays = asyncio.run(_first_audio_delays(api, secret))
            break
        except Exception as exc:  # noqa: BLE001
            failure = f"{type(exc).__name__} {str(exc)[:120]}".strip()
    if not delays:
        gate.add("Réactivité du Live", False, f"session impossible ({failure})")
        return
    median = statistics.median(delays)
    gate.add("Réactivité du Live", median <= limit,
             f"premier son en {median:.1f} s (médiane ; {', '.join(f'{d:.1f}' for d in delays)} s), seuil {limit:g} s")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--api", default=os.getenv("MOOV_API_URL", "https://api-production-c0fd.up.railway.app"))
    parser.add_argument("--web", required=True)
    args = parser.parse_args()
    api, web = args.api.rstrip("/"), args.web.rstrip("/")
    key, secret = os.getenv("ASSISTANT_API_KEY", ""), os.getenv("SESSION_SECRET", "")
    gate = Gate()
    headers = {"X-Assistant-Api-Key": key, "X-Moov-Usage": "test"} if key else {}
    with httpx.Client(timeout=120.0, follow_redirects=True, headers=headers) as client:
        check_api(gate, client, api)
    with httpx.Client(timeout=120.0, follow_redirects=True) as client:
        info = check_web(gate, client, web)
        check_apk(gate, client, web, info)
    # Sans clé service (API locale qui n'en exige pas), le contrôle voix tourne quand même.
    check_voice_rules(gate, api)
    if secret:
        check_live_latency(gate, api, secret)
    else:
        gate.add("Réactivité du Live", False, "SESSION_SECRET absent : non vérifié")
    report = gate.markdown()
    summary = os.getenv("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as fh:
            fh.write(report + "\n")
    print("\n" + report)
    return 0 if gate.passed else 1


if __name__ == "__main__":
    sys.exit(main())
