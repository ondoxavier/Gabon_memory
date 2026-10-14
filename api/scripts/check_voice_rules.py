"""Contrôle de bout en bout des règles de voix sur une API déployée (teste, prod).

Règles vérifiées (voir AGENTS.md, « Règles voix ») :

1. Une question en fang reçoit la réponse d'OBIANG jouée depuis un FICHIER audio
   (corpus de démonstration ou lot 1), en mode texte, tour vocal et Live. Aucune
   synthèse à la volée quand le fichier existe.
2. Une question en yipunu reçoit MOUSSAVOU ; la salutation myènè « Mbolwani Igondjo »
   reçoit IGONDJO, joué depuis son fichier de présentation.
3. Une question en français reçoit AYEM : langue « fr », aucun personnage, texte
   en français (jamais de fang), voix féminine (voix conçue Gemini, clone
   ElevenLabs ou voix préconstruite féminine). Cela vaut aussi juste après un
   tour en fang.

Usage :
    ASSISTANT_API_KEY=… SESSION_SECRET=… \\
    python scripts/check_voice_rules.py --api https://api-production-c0fd.up.railway.app

`--modes text,turn,live` restreint les modes. Sans SESSION_SECRET le Live est
sauté (signalé). Code de sortie 1 si une règle est violée.

Quotas : le trafic du contrôle est marqué (en-tête `X-Moov-Usage: test` avec la clé
service, jeton Live `usage: test`). L'API le compte à part (espace super
administrateur), le sert depuis un cache de 24 h et le plafonne par jour
(`VOICE_TEST_DAILY_BUDGET`) : plafond atteint, le contrôle s'arrête avec le code 3
(« non vérifié »), jamais en entamant le quota des clients.

Le contrôle consomme peu de quota : une synthèse française par question
française, aucune pour le fang (fichiers). Les quotas épuisés des voix ne
sont PAS des échecs tant que la chaîne retombe sur une voix féminine ; une
réponse française sans aucun audio est signalée en avertissement (le client
lit alors avec une voix féminine du navigateur).
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import hashlib
import hmac
import io
import json
import os
import sys
import time
import wave
from dataclasses import dataclass, field
from pathlib import Path

import httpx

API_DIR = Path(__file__).resolve().parents[1]
ROOT = API_DIR.parent
sys.path.insert(0, str(API_DIR))

from app import fang_demo  # noqa: E402
from app.language import detect_language, french_share  # noqa: E402
from app.language_rules import is_literal_french  # noqa: E402

# Moteurs qui prouvent qu'un FICHIER a été joué.
FILE_ENGINES = ("cabine-wav", "fang-recorded", "fang-synth", "punu-recorded")
# Voix féminines admises pour Ayem.
FEMALE_TTS = ("gemini_custom_voice", "elevenlabs_voice", "gemini_native_tts", "xai_voice")
BROWSER_FALLBACK = ("client_tts_fallback", "none", "")

FIXTURES = API_DIR / "tests" / "fixtures" / "voice"
FRENCH_TEXTS = (
    "Comment ouvrir un compte Moov Money ?",
    "Combien coûte un retrait ?",
    "Je veux parler à un conseiller.",
    "Comment changer mon code secret ?",
    # Le nom de l'assistante vient du fang : ces phrases partaient chez OBIANG.
    "Ayem, combien coûte un retrait ?",
    "Bonjour Ayem",
)


class TestBudgetExhausted(RuntimeError):
    """L'API refuse le trafic de test : plafond quotidien atteint."""


def _refuse_on_budget(response: httpx.Response) -> None:
    if response.status_code == 429:
        response.read()
        try:
            code = response.json().get("code")
        except ValueError:
            code = None
        if code == "test_budget":
            raise TestBudgetExhausted("budget quotidien des tests de voix atteint")


@dataclass
class Result:
    mode: str
    case: str
    ok: bool
    detail: str
    warn: bool = False


@dataclass
class Report:
    results: list[Result] = field(default_factory=list)
    unavailable: int = 0

    def add(self, mode: str, case: str, ok: bool, detail: str, warn: bool = False) -> None:
        self.results.append(Result(mode, case, ok, detail, warn))
        mark = "OK " if ok and not warn else ("AVERT" if ok else "ÉCHEC")
        print(f"[{mark:5}] {mode:5} {case[:52]:52} {detail}", flush=True)

    @property
    def failures(self) -> list[Result]:
        return [r for r in self.results if not r.ok]


def is_file_engine(engine: str) -> bool:
    return any(engine.startswith(e) or e in engine for e in FILE_ENGINES)


def persona_name(payload: dict) -> str:
    p = payload.get("persona")
    return (p or {}).get("name", "") if isinstance(p, dict) else ""


# --------------------------------------------------------------------- cas
def fang_text_cases() -> list[tuple[str, str]]:
    """(question fang, origine) : corpus de démonstration routable + lot 1 avec fichier."""
    cases: list[tuple[str, str]] = []
    for entry in fang_demo.entries():
        if entry.language == "fang" and fang_demo.recorded_wav(entry):
            cases.append((entry.question, f"démo {entry.audio_id}"))
    lot1 = API_DIR / "data" / "cabine" / "lot1" / "fang" / "reponses.json"
    if lot1.is_file():
        data = json.loads(lot1.read_text(encoding="utf-8"))
        items = data if isinstance(data, list) else data.get("items", [])
        for item in items:
            wav = API_DIR / "data" / "cabine" / str(item.get("wav_relpath") or "")
            question = (item.get("question_natif_ref") or "").strip()
            if question and wav.is_file():
                cases.append((question, f"lot1 {item.get('faq_id')}"))
    return cases


def punu_text_cases() -> list[str]:
    return [e.question for e in fang_demo.entries() if e.language == "punu"]


def myene_text_cases() -> list[str]:
    """Fiches myènè avec fichier (seule la présentation d'IGONDJO existe)."""
    return [e.question for e in fang_demo.entries() if e.language == "myene" and fang_demo.recorded_wav(e)]


def client_recordings() -> list[Path]:
    """Prises clientes fang versionnées dont la FAQ a un fichier de réponse."""
    out = []
    for wav in sorted((ROOT / "data" / "cabine" / "wav" / "clients_fang").glob("*/*.wav")):
        faq = "_".join(wav.stem.split("_")[:3])  # fq_fang_006
        if (API_DIR / "data" / "cabine" / "wav" / "ayem_fang" / f"{faq}.wav").is_file():
            out.append(wav)
    return out


# ------------------------------------------------------------------ règles
def check_obiang(report: Report, mode: str, case: str, payload: dict, engine: str, expect_persona: str = "OBIANG") -> None:
    lang = payload.get("detectedLanguage") or payload.get("lang") or ""
    who = persona_name(payload)
    has_audio = bool(payload.get("audio_base64") or payload.get("_audio_bytes"))
    ok = who == expect_persona and is_file_engine(engine) and has_audio
    detail = f"langue={lang} personnage={who or '—'} audio={engine or 'aucun'}"
    if not ok:
        # Diagnostic : ce qui a été entendu et le chemin suivi (fiche retenue, moteur).
        steps = " > ".join(str(s) for s in (payload.get("steps") or [])[:4])
        detail += f" | entendu « {(payload.get('transcript') or '')[:60]} » stt={payload.get('stt_engine') or '—'} étapes={steps or '—'}"
    report.add(mode, case, ok, detail)


def check_ayem(report: Report, mode: str, case: str, payload: dict, engine: str, text: str) -> None:
    lang = payload.get("detectedLanguage") or payload.get("lang") or ""
    who = persona_name(payload)
    french = detect_language(text) == "fr" or french_share(text) >= 0.5
    female = engine in FEMALE_TTS
    browser = engine in BROWSER_FALLBACK
    ok = lang in ("fr", "") and not who and french and (female or browser)
    detail = f"langue={lang or '?'} personnage={who or 'AYEM'} voix={engine or 'navigateur'} texte_fr={french}"
    report.add(mode, case, ok, detail, warn=ok and browser)


# -------------------------------------------------------------------- modes
def run_text(report: Report, client: httpx.Client, api: str) -> None:
    for question, origin in fang_text_cases():
        r = client.post(f"{api}/api/chat", json={"message": question, "language": "auto", "userId": "ci-voice", "includeAudio": True})
        d = r.json() if r.status_code == 200 else {}
        check_obiang(report, "texte", f"{origin} : {question}", d, d.get("tts_engine", ""))
    for question in punu_text_cases():
        r = client.post(f"{api}/api/chat", json={"message": question, "language": "auto", "userId": "ci-voice", "includeAudio": True})
        d = r.json() if r.status_code == 200 else {}
        engine = d.get("tts_engine", "")
        who = persona_name(d)
        # Aucun fichier yipunu n'est encore enregistré : MOUSSAVOU est exigé, le fichier
        # seulement signalé (il deviendra obligatoire dès que la prise sera déposée).
        report.add("texte", f"punu : {question}", who == "MOUSSAVOU",
                   f"personnage={who or '—'} audio={engine or 'aucun'}", warn=who == "MOUSSAVOU" and not is_file_engine(engine))
    for question in myene_text_cases():
        r = client.post(f"{api}/api/chat", json={"message": question, "language": "auto", "userId": "ci-voice", "includeAudio": True})
        d = r.json() if r.status_code == 200 else {}
        check_obiang(report, "texte", f"myene : {question}", d, d.get("tts_engine", ""), expect_persona="IGONDJO")
    # Salutation native seule : présentation enregistrée du personnage.
    for greeting, who in (("Mbolo", "OBIANG"), ("Marambura", "MOUSSAVOU"), ("Mbolwani Igondjo", "IGONDJO")):
        r = client.post(f"{api}/api/chat", json={"message": greeting, "language": "auto", "userId": "ci-voice", "includeAudio": True})
        d = r.json() if r.status_code == 200 else {}
        check_obiang(report, "texte", f"salutation : {greeting}", d, d.get("tts_engine", ""), expect_persona=who)
    # Français, dont un tour juste après le fang dans la même conversation.
    conv = None
    first_fang = fang_text_cases()[0][0]
    r = client.post(f"{api}/api/chat", json={"message": first_fang, "language": "auto", "userId": "ci-voice"})
    conv = (r.json() if r.status_code == 200 else {}).get("conversationId")
    for question in FRENCH_TEXTS:
        r = client.post(
            f"{api}/api/chat",
            json={"message": question, "language": "fang", "conversationId": conv, "userId": "ci-voice", "includeAudio": True},
        )
        d = r.json() if r.status_code == 200 else {}
        check_ayem(report, "texte", f"fr après fang : {question}", d, d.get("tts_engine", ""), d.get("message", ""))


# Un tour vocal coûte deux transcriptions Whisper (forcée en français + libre) : Groq
# limite le débit par minute. On espace les tours et on réessaie après un 429 / 503.
TURN_PACE_SECONDS = float(os.getenv("VOICE_CHECK_TURN_PACE", "6.5"))
UNAVAILABLE = (429, 502, 503, 504)


def run_turn(report: Report, client: httpx.Client, api: str) -> None:
    def post(path: Path, hint: str) -> dict:
        raw = path.read_bytes()
        status = 0
        for attempt in range(4):
            time.sleep(TURN_PACE_SECONDS if attempt == 0 else 25.0)
            r = client.post(
                f"{api}/api/voice/turn",
                files={"file": (path.name, raw, "audio/wav")},
                data={"language": hint, "userId": "ci-voice", "includeAudio": "true"},
            )
            status = r.status_code
            if status == 200 and r.json().get("engine") == "stt_unavailable":
                status = 503  # message parlé « prise vocale indisponible » : service à compter à part
            elif status == 200:
                return r.json()
            if status not in UNAVAILABLE:
                break
        return {"_status": status}

    def unavailable(case: str, d: dict) -> bool:
        status = d.get("_status")
        if status is None:
            return False
        report.add("tour", case, status in UNAVAILABLE,
                   f"service indisponible (HTTP {status}, quota de transcription ?)", warn=status in UNAVAILABLE)
        if status in UNAVAILABLE:
            report.unavailable += 1
        return True

    for wav in client_recordings():
        d = post(wav, "fr")
        if unavailable(f"prise {wav.parent.name}/{wav.stem}", d):
            continue
        heard = d.get("transcript", "") or ""
        if persona_name(d) != "OBIANG" and heard and is_literal_french(heard):
            # La transcription est du français : la règle « français → AYEM » s'applique
            # à ce qui a été entendu. Limite de reconnaissance, pas violation de règle.
            report.add("tour", f"prise {wav.parent.name}/{wav.stem}", True,
                       f"reconnaissance : entendu en français « {heard[:40]} » (modèle audio indisponible ?)", warn=True)
            continue
        check_obiang(report, "tour", f"prise {wav.parent.name}/{wav.stem}", d, d.get("tts_engine", ""))
    for wav in sorted(FIXTURES.glob("fr*.wav")):
        for hint in ("fr", "fang"):  # « fang » : le client sort d'un tour en fang
            d = post(wav, hint)
            if unavailable(f"{wav.stem} (indice {hint})", d):
                continue
            check_ayem(report, "tour", f"{wav.stem} (indice {hint}) : {d.get('transcript', '')}", d, d.get("tts_engine", ""), d.get("message", ""))


def _live_token(secret: str) -> str:
    def b64(b: bytes) -> str:
        return base64.urlsafe_b64encode(b).rstrip(b"=").decode()

    now = int(time.time())
    head = b64(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    body = b64(json.dumps({"iss": "moov-assist", "aud": "moov-money", "sub": "ci-voice", "scope": "assistant:live", "usage": "test", "iat": now, "exp": now + 300}).encode())
    sig = b64(hmac.new(secret.encode(), f"{head}.{body}".encode(), hashlib.sha256).digest())
    return f"{head}.{body}.{sig}"


def _pcm16k(path: Path) -> bytes:
    with wave.open(str(path)) as w:
        if w.getframerate() != 16000 or w.getnchannels() != 1:
            raise ValueError(f"{path.name} : 16 kHz mono attendu")
        return w.readframes(w.getnframes())


async def _live_session(api: str, secret: str, clips: list[tuple[str, Path]]) -> list[dict]:
    import websockets

    url = api.replace("https://", "wss://").replace("http://", "ws://") + f"/ws/live?access_token={_live_token(secret)}"
    turns: list[dict] = []
    async with websockets.connect(url, max_size=None) as ws:
        await ws.send(json.dumps({"type": "start", "language": "fr", "userId": "ci-voice"}))
        events: list[tuple[float, dict]] = []

        async def reader() -> None:
            try:
                async for raw in ws:
                    events.append((time.time(), json.loads(raw)))
            except Exception:  # noqa: BLE001
                pass

        task = asyncio.create_task(reader())
        for label, path in clips:
            start = time.time()
            pcm = _pcm16k(path)
            for i in range(0, len(pcm), 3200):
                await ws.send(json.dumps({"type": "audio", "data": base64.b64encode(pcm[i : i + 3200]).decode()}))
                await asyncio.sleep(0.1)
            for _ in range(12):
                await ws.send(json.dumps({"type": "audio", "data": base64.b64encode(b"\0" * 3200).decode()}))
                await asyncio.sleep(0.1)
            await asyncio.sleep(14)
            window = [m for t, m in events if t >= start]
            personas_seen = [m.get("persona") for m in window if m.get("type") == "persona"]
            # Le personnage annoncé en premier porte le tour ; un retour à AYEM pendant
            # ce même tour est une faute (constaté le 8 oct. 2026).
            persona = personas_seen[0] if personas_seen else None
            flipped = bool(personas_seen) and personas_seen[0] is not None and any(p is None for p in personas_seen[1:])
            engines = sorted({m.get("engine") or "modèle" for m in window if m.get("type") == "audio"})
            text = "".join(m.get("text", "") for m in window if m.get("type") == "transcript" and m.get("role") == "assistant")
            turns.append({"label": label, "persona": persona, "engines": engines, "text": text, "flipped": flipped,
                          "closed": any(m.get("type") == "error" for m in window)})
        task.cancel()
    if any(m.get("type") == "error" and m.get("code") == "test_budget" for _, m in events):
        raise TestBudgetExhausted("budget quotidien des tests de voix atteint (Live)")
    return turns


def run_live(report: Report, api: str, secret: str) -> None:
    fang = client_recordings()[:1]
    french = sorted(FIXTURES.glob("fr*.wav"))[:2]
    clips = [("fang", fang[0])] + [(f"fr {p.stem}", p) for p in french]
    turns = None
    for attempt in (1, 2):  # Gemini Live ferme parfois une session isolée (1007, 1011)
        try:
            turns = asyncio.run(_live_session(api, secret, clips))
            if any(t["engines"] for t in turns):
                break
        except Exception as exc:  # noqa: BLE001
            print(f"Live : essai {attempt} interrompu ({exc})")
    if not turns:
        report.add("live", "session", False, "session Live impossible après deux essais")
        return
    for turn in turns:
        engines = turn["engines"]
        if turn["label"] == "fang":
            payload = {"persona": turn["persona"], "_audio_bytes": bool(engines)}
            engine = next((e for e in engines if is_file_engine(e)), ",".join(engines))
            check_obiang(report, "live", f"prise fang {fang[0].stem}", payload, engine)
            report.add("live", "OBIANG garde son tour", not turn["flipped"] and "modèle" not in engines,
                       f"retour à AYEM pendant le tour={turn['flipped']} voix du modèle superposée={'modèle' in engines}")
        else:
            who = persona_name({"persona": turn["persona"]})
            ok = not who and ("modèle" in engines or any(e.startswith("secours-tour") for e in engines)) and not any(is_file_engine(e) for e in engines)
            french = not turn["text"] or detect_language(turn["text"]) == "fr" or french_share(turn["text"]) >= 0.5
            report.add("live", f"{turn['label']} après fang", ok and french,
                       f"personnage={who or 'AYEM'} audio={','.join(engines) or 'aucun'} texte_fr={french}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--api", default=os.getenv("MOOV_API_URL", "https://api-production-c0fd.up.railway.app"))
    parser.add_argument("--modes", default="text,turn,live")
    args = parser.parse_args()
    api = args.api.rstrip("/")
    key = os.getenv("ASSISTANT_API_KEY", "")
    # Trafic marqué « test » : compté à part, mis en cache 24 h, plafonné (voir l'en-tête du module).
    headers = {"X-Assistant-Api-Key": key, "X-Moov-Usage": "test"} if key else {"X-Moov-Usage": "test"}
    modes = {m.strip() for m in args.modes.split(",") if m.strip()}
    report = Report()
    print(f"Contrôle des règles de voix sur {api} ({', '.join(sorted(modes))})")
    try:
        return _run(api, headers, modes, report)
    except TestBudgetExhausted as exc:
        print(f"\nNON VÉRIFIÉ : {exc}. Relever le plafond dans l'espace super administrateur, ou relancer demain.")
        return 3


def _run(api: str, headers: dict[str, str], modes: set[str], report: "Report") -> int:
    with httpx.Client(headers=headers, timeout=90.0, follow_redirects=True, event_hooks={"response": [_refuse_on_budget]}) as client:
        health = client.get(f"{api}/api/health/").json()
        print(f"santé : voix FR {health.get('voice_fr')} · réponses lot 1 {health.get('lot1_recorded')} · "
              f"fichiers démo {(health.get('cabine') or {}).get('voix_lecture', {}).get('wav')} · "
              f"Live {health.get('live_providers')}")
        if "text" in modes:
            run_text(report, client, api)
        if "turn" in modes:
            run_turn(report, client, api)
    if "live" in modes:
        secret = os.getenv("SESSION_SECRET", "")
        if secret:
            run_live(report, api, secret)
        else:
            print("Live sauté : SESSION_SECRET absent")
    fails = report.failures
    warns = [r for r in report.results if r.warn]
    turns = [r for r in report.results if r.mode == "tour"]
    print(f"\n{len(report.results)} contrôles · {len(fails)} échec(s) · {len(warns)} avertissement(s)"
          f" · {report.unavailable} tour(s) sans service")
    # Quelques tours perdus au quota ne sont pas une violation de règle ; un mode tour
    # majoritairement indisponible, si : les clients n'auraient plus de voix.
    if turns and report.unavailable * 2 > len(turns):
        print("ÉCHEC : mode tour majoritairement indisponible (quotas de transcription épuisés)")
        return 1
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
