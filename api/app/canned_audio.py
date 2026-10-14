"""Réponses fang pré-enregistrées (cabine lot 1) servies à la place du TTS.

Les réponses d'Ayem enregistrées en cabine sont suivies dans
`data/cabine/lot1/{langue}/reponses.json` (une ligne par `faq_id`, WAV sous
`data/cabine/{wav_relpath}`). Quand le RAG renvoie une réponse « fang-canned »
pour une FAQ qui possède un WAV, l'API renvoie ce WAV au lieu de synthétiser.

Réponses à variables (`{solde}`, `{adresse}`…) : le texte natif porte la variable
et la colonne `decoupage` indique, en secondes, la plage du WAV qu'elle occupe
(`solde=0.95-1.30`). À la lecture, cette plage est retirée, la valeur du moment
est prononcée en français (règle keep_fr) par une voix d'homme proche du
personnage qui porte la prise (OBIANG en fang, MOUSSAVOU en yipunu, IGONDJO en myènè), à un niveau
sonore aligné sur l'enregistrement, et le tout est recollé : enregistrement avant
+ valeur + enregistrement après. Sans voix masculine disponible, la valeur devient
un court silence : jamais une voix de femme au milieu de la prise d'un homme.

Réglages :
- `FANG_RECORDED_AUDIO=0` désactive la lecture (retour au TTS) ;
- `FANG_RECORDED_STRICT=1` n'autorise que les lignes dont le texte natif est
  `ok` / `validated` et l'audio au moins `controle` (règle du lot 1). Par défaut,
  tout WAV présent est lu, y compris les réponses enregistrées sur un texte
  encore `draft`, pour les démonstrations.

Les fichiers de synthèse (note « synthèse … » dans `reponses.csv`) sont servis
avec le moteur `fang-synth`, les prises humaines avec `fang-recorded`. Une ligne
dont les notes contiennent « ne pas jouer » n'est jamais servie.
"""

from __future__ import annotations

import array
import base64
import io
import json
import os
import re
import wave
from collections.abc import Callable
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

API_DIR = Path(__file__).resolve().parents[1]
ROOT = API_DIR.parent
CABINE_DIRS: list[Path] = [ROOT / "data" / "cabine", API_DIR / "data" / "cabine"]

_PLAYABLE_AUDIO = {"controle", "valide", "branche"}
_VALID_TEXT = {"ok", "validated"}
_TRUE = {"1", "true", "yes", "on"}
_VAR = re.compile(r"\{([a-z_]+)\}")
_SPAN = re.compile(r"^\s*([a-z_]+)\s*=\s*([0-9]+(?:[.,][0-9]+)?)\s*-\s*([0-9]+(?:[.,][0-9]+)?)\s*$")
_JOIN_SILENCE_MS = 60
_MUTED_VALUE_MS = 350  # plage d'une valeur inconnue ou imprononçable
_FADE_MS = 12

Speaker = Callable[[str], tuple[bytes, str]]


@dataclass(frozen=True)
class Recording:
    faq_id: str
    path: Path
    statut_audio: str
    statut_texte: str
    synthetic: bool
    blocked: bool = False
    texte_natif: str = ""
    decoupage: dict[str, tuple[float, float]] = field(default_factory=dict)

    @property
    def engine(self) -> str:
        return "fang-synth" if self.synthetic else "fang-recorded"

    @property
    def validated(self) -> bool:
        return self.statut_texte in _VALID_TEXT and self.statut_audio in _PLAYABLE_AUDIO

    @property
    def variables(self) -> list[str]:
        seen: list[str] = []
        for name in _VAR.findall(self.texte_natif):
            if name not in seen:
                seen.append(name)
        return seen

    @property
    def renderable(self) -> bool:
        """Toutes les variables du texte ont une plage de découpage."""
        return all(v in self.decoupage for v in self.variables)


def enabled() -> bool:
    return (os.getenv("FANG_RECORDED_AUDIO") or "1").strip().lower() in _TRUE


def strict() -> bool:
    return (os.getenv("FANG_RECORDED_STRICT") or "").strip().lower() in _TRUE


def parse_decoupage(raw: str) -> dict[str, tuple[float, float]]:
    """`solde=0.95-1.30;adresse=2.1-3.4` → {nom: (début, fin)} en secondes."""
    out: dict[str, tuple[float, float]] = {}
    for part in (raw or "").split(";"):
        m = _SPAN.match(part)
        if not m:
            continue
        t1 = float(m.group(2).replace(",", "."))
        t2 = float(m.group(3).replace(",", "."))
        if t2 > t1 >= 0:
            out[m.group(1)] = (t1, t2)
    return out


def format_decoupage(spans: dict[str, tuple[float, float]]) -> str:
    return ";".join(f"{k}={a:.2f}-{b:.2f}" for k, (a, b) in sorted(spans.items(), key=lambda x: x[1]))


def _is_synthetic(item: dict) -> bool:
    notes = str(item.get("notes") or "").lower()
    link = str(item.get("lien_audio") or "").lower()
    speaker = str(item.get("speaker_id") or "").lower()
    return "synthèse" in notes or "synth_" in link or speaker.startswith("tts_")


@lru_cache(maxsize=4)
def index(language: str = "fang") -> dict[str, Recording]:
    """`faq_id` → enregistrement présent sur disque (premier dossier cabine qui l'a)."""
    out: dict[str, Recording] = {}
    for cabine in CABINE_DIRS:
        path = cabine / "lot1" / language / "reponses.json"
        if not path.is_file():
            continue
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        items = data.get("items") if isinstance(data, dict) else data
        for item in items or []:
            if not isinstance(item, dict):
                continue
            faq_id = str(item.get("faq_id") or "").strip()
            rel = str(item.get("wav_relpath") or "").strip()
            if not faq_id or not rel or faq_id in out:
                continue
            wav = cabine / rel
            if not wav.is_file():
                continue
            out[faq_id] = Recording(
                faq_id=faq_id,
                path=wav,
                statut_audio=str(item.get("statut_audio") or "").strip().lower(),
                statut_texte=str(item.get("statut_texte") or "").strip().lower(),
                synthetic=_is_synthetic(item),
                blocked="ne pas jouer" in str(item.get("notes") or "").lower(),
                texte_natif=" ".join(str(item.get("texte_natif") or "").split()),
                decoupage=parse_decoupage(str(item.get("decoupage") or "")),
            )
    return out


def reload() -> None:
    index.cache_clear()


def find(doc_id: str, language: str = "fang") -> Recording | None:
    """Enregistrement jouable pour une FAQ, selon les réglages."""
    if not enabled() or not doc_id:
        return None
    rec = index(language).get(doc_id.strip())
    if not rec or rec.blocked:
        return None
    if strict() and not rec.validated:
        return None
    return rec


# --- Valeurs prononcées -----------------------------------------------------

_UNITS = ["zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix",
          "onze", "douze", "treize", "quatorze", "quinze", "seize"]
_TENS = {10: "dix", 20: "vingt", 30: "trente", 40: "quarante", 50: "cinquante", 60: "soixante",
         80: "quatre-vingt"}


def _below_100(n: int) -> str:
    if n < 17:
        return _UNITS[n]
    if n < 20:
        return "dix-" + _UNITS[n - 10]
    if n < 70:
        tens, unit = divmod(n, 10)
        base = _TENS[tens * 10]
        if unit == 0:
            return base
        if unit == 1:
            return f"{base} et un"
        return f"{base}-{_UNITS[unit]}"
    if n < 80:
        rest = n - 60
        if rest == 11:
            return "soixante et onze"
        return "soixante-" + _below_100(rest)
    rest = n - 80
    if rest == 0:
        return "quatre-vingts"
    return "quatre-vingt-" + _below_100(rest)


def _below_1000(n: int) -> str:
    hundreds, rest = divmod(n, 100)
    if hundreds == 0:
        return _below_100(rest)
    head = "cent" if hundreds == 1 else f"{_UNITS[hundreds]} cent"
    if rest == 0:
        return head + ("s" if hundreds > 1 else "")
    return f"{head} {_below_100(rest)}"


def fr_number_words(n: int) -> str:
    """12500 → « douze mille cinq cents » (lecture française des montants, règle keep_fr)."""
    if n < 0:
        return "moins " + fr_number_words(-n)
    if n < 1000:
        return _below_1000(n)
    parts: list[str] = []
    for scale, singular, plural in ((1_000_000_000, "milliard", "milliards"), (1_000_000, "million", "millions")):
        count, n = divmod(n, scale)
        if count:
            parts.append(f"{_below_1000(count)} {plural if count > 1 else singular}")
    thousands, rest = divmod(n, 1000)
    if thousands:
        parts.append("mille" if thousands == 1 else f"{_below_1000(thousands)} mille")
    if rest:
        parts.append(_below_1000(rest))
    return " ".join(parts)


def spoken_value(name: str, value: str) -> str:
    """Forme à prononcer : les nombres en toutes lettres, le reste tel quel."""
    digits = re.sub(r"[\s  ]", "", str(value))
    if re.fullmatch(r"-?\d+", digits):
        return fr_number_words(int(digits))
    return str(value).strip()


# --- Audio PCM 16 bit mono --------------------------------------------------

def _read_wav_bytes(data: bytes) -> tuple[array.array, int]:
    with wave.open(io.BytesIO(data), "rb") as w:
        if w.getsampwidth() != 2:
            raise ValueError("WAV 16 bit attendu")
        channels = w.getnchannels()
        rate = w.getframerate()
        pcm = array.array("h")
        pcm.frombytes(w.readframes(w.getnframes()))
    if channels > 1:
        pcm = array.array("h", pcm[::channels])
    return pcm, rate


def _resample(pcm: array.array, src: int, dst: int) -> array.array:
    if src == dst or not pcm:
        return pcm
    n_out = max(1, int(len(pcm) * dst / src))
    out = array.array("h", bytes(2 * n_out))
    ratio = src / dst
    last = len(pcm) - 1
    for i in range(n_out):
        pos = i * ratio
        j = int(pos)
        if j >= last:
            out[i] = pcm[last]
            continue
        frac = pos - j
        out[i] = int(pcm[j] * (1 - frac) + pcm[j + 1] * frac)
    return out


def _fade(pcm: array.array, rate: int, ms: int = _FADE_MS) -> array.array:
    n = min(len(pcm) // 2, int(rate * ms / 1000))
    if n <= 0:
        return pcm
    out = array.array("h", pcm)
    for i in range(n):
        g = i / n
        out[i] = int(out[i] * g)
        out[-1 - i] = int(out[-1 - i] * g)
    return out


def _silence(rate: int, ms: int) -> array.array:
    return array.array("h", bytes(2 * int(rate * ms / 1000)))


def _wav_bytes(pcm: array.array, rate: int) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm.tobytes())
    return buf.getvalue()


def decode_audio(data: bytes, mime: str) -> tuple[array.array, int]:
    """WAV ou PCM brut (`audio/pcm;rate=16000`) → (échantillons, fréquence)."""
    if data[:4] == b"RIFF" or "wav" in (mime or ""):
        return _read_wav_bytes(data)
    if "pcm" in (mime or "") or "L16" in (mime or ""):
        rate = 16000
        if "rate=" in mime:
            try:
                rate = int(mime.split("rate=")[-1].split(";")[0])
            except ValueError:
                rate = 16000
        pcm = array.array("h")
        pcm.frombytes(data[: len(data) - (len(data) % 2)])
        return pcm, rate
    raise ValueError(f"format audio non décodable sans ffmpeg : {mime}")


_SPOKEN_CACHE: dict[str, tuple[bytes, str]] = {}
_SPOKEN_CACHE_MAX = 64

# Langue de la prise → personnage dont la voix d'homme prononce la valeur.
_VALUE_SPEAKER = {"fang": "obiang", "punu": "moussavou", "myene": "igondjo"}


def value_speaker_for(language: str) -> Speaker:
    """Voix qui prononce la valeur dans une prise de cette langue, mise en cache :
    le même solde redit plusieurs fois ne coûte qu'un appel."""
    persona_id = _VALUE_SPEAKER.get((language or "").lower(), "obiang")

    def speak(text: str) -> tuple[bytes, str]:
        key = f"{persona_id}:{text}"
        cached = _SPOKEN_CACHE.get(key)
        if cached is not None:
            return cached
        from app.voice import synthesize_persona_value

        audio, mime, _engine = synthesize_persona_value(text, persona_id)
        if len(_SPOKEN_CACHE) >= _SPOKEN_CACHE_MAX:
            _SPOKEN_CACHE.pop(next(iter(_SPOKEN_CACHE)))
        _SPOKEN_CACHE[key] = (audio, mime)
        return audio, mime

    return speak


def _default_speak(text: str) -> tuple[bytes, str]:
    """Valeur prononcée par la voix d'OBIANG (prises fang du lot 1)."""
    return value_speaker_for("fang")(text)


def _rms(pcm: array.array) -> float:
    """Niveau efficace des passages parlés (les silences sont ignorés)."""
    voiced = [x for x in pcm if abs(x) > 500]
    if not voiced:
        return 0.0
    return (sum(x * x for x in voiced) / len(voiced)) ** 0.5


def _match_level(value: array.array, reference: array.array) -> array.array:
    """Aligne le niveau de la valeur sur celui de l'enregistrement, pour que le
    montant ne surgisse ni plus fort ni plus faible que la voix qui l'entoure."""
    ref, val = _rms(reference), _rms(value)
    if not ref or not val:
        return value
    gain = max(0.5, min(3.0, ref / val))
    return array.array("h", (max(-32768, min(32767, int(x * gain))) for x in value))


def render(
    doc_id: str,
    values: dict[str, str] | None = None,
    language: str = "fang",
    *,
    speak: Speaker | None = None,
) -> dict | None:
    """Charge utile audio (forme de `voice.maybe_tts_b64`, plus `text`) ou None.

    Sans variable : le WAV tel quel. Avec variables : découpage + valeur prononcée,
    à condition que chaque variable ait sa plage (`decoupage`) et sa valeur.
    """
    rec = find(doc_id, language)
    if not rec:
        return None
    from app.voice import assert_audio_size  # import tardif : voice charge les lexiques

    names = rec.variables
    if not names:
        try:
            raw = rec.path.read_bytes()
            assert_audio_size(raw)
        except Exception:  # noqa: BLE001
            return None
        return {
            "audio_base64": base64.b64encode(raw).decode("ascii"),
            "audio_mime": "audio/wav",
            "tts_engine": rec.engine,
            "text": rec.texte_natif,
        }

    values = values or {}
    if not rec.renderable:
        return None
    try:
        pcm, rate = _read_wav_bytes(rec.path.read_bytes())
    except Exception:  # noqa: BLE001
        return None
    speak = speak or (_default_speak if language == "fang" else value_speaker_for(language))
    gap = _silence(rate, _JOIN_SILENCE_MS)
    out = array.array("h")
    cursor = 0
    # Règle voix : OBIANG répond avec son fichier. Si la valeur est inconnue ou ne
    # peut être prononcée (quota de synthèse), sa plage devient un court silence et
    # la valeur reste écrite à l'écran : jamais de resynthèse de toute la réponse,
    # jamais la valeur d'exemple prononcée pendant l'enregistrement.
    muted = False
    for name, (t1, t2) in sorted(rec.decoupage.items(), key=lambda x: x[1]):
        if name not in names:
            continue
        a, b = int(t1 * rate), min(int(t2 * rate), len(pcm))
        if a < cursor or a > len(pcm):
            return None
        value_pcm = None
        if str(values.get(name, "")).strip():
            try:
                audio, mime = speak(spoken_value(name, values[name]))
                vpcm, vrate = decode_audio(audio, mime)
                value_pcm = _fade(_match_level(_resample(vpcm, vrate, rate), pcm), rate)
            except Exception:  # noqa: BLE001
                value_pcm = None
        out.extend(_fade(array.array("h", pcm[cursor:a]), rate))
        out.extend(gap)
        if value_pcm is None:
            muted = True
            out.extend(_silence(rate, _MUTED_VALUE_MS))
        else:
            out.extend(value_pcm)
        out.extend(gap)
        cursor = b
    out.extend(_fade(array.array("h", pcm[cursor:]), rate))
    wav = _wav_bytes(out, rate)
    try:
        assert_audio_size(wav)
    except Exception:  # noqa: BLE001
        return None
    text = rec.texte_natif
    for name in names:
        text = text.replace("{" + name + "}", str(values.get(name, "") or "…").strip())
    return {
        "audio_base64": base64.b64encode(wav).decode("ascii"),
        "audio_mime": "audio/wav",
        "tts_engine": rec.engine + ("+valeur_muette" if muted else "+valeur"),
        "text": text,
    }


def recorded_audio_b64(doc_id: str, language: str = "fang") -> dict | None:
    """Compatibilité : WAV tel quel, sans rendu de variables."""
    out = render(doc_id, {}, language)
    if out:
        out.pop("text", None)
    return out
