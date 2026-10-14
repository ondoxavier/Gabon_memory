"""Réponse enregistrée pendant le Live.

Le Live (Gemini) ne sait pas prononcer le fang : quand ce que dit le client
correspond à une fiche du corpus de démonstration ou à une FAQ du lot 1, l'API
sert elle-même la réponse native, texte et audio humain, et laisse tomber ce
que le modèle aurait dit sur ce tour. Même ordre que le tour vocal : corpus de
démonstration d'abord, puis lot 1 en fang.

Le client reçoit les mêmes messages qu'avec Gemini (`language`, `transcript`,
`audio` en PCM 16 bit avec son débit dans le mime, `turn_complete`), plus
`persona` pour afficher OBIANG, MOUSSAVOU ou IGONDJO.
"""

from __future__ import annotations

import array
import base64
import io
import logging
import math
import os
import wave
from dataclasses import dataclass

from app import canned_audio, fang_demo, personas
from app.language import detect_language

from app.logsafe import masked  # noqa: E402  (journaux sans transcription en clair)

logger = logging.getLogger(__name__)

_CHUNK_BYTES = 32_000  # ~0,67 s à 24 kHz, ~1 s à 16 kHz : lecture fluide côté client


@dataclass(frozen=True)
class LivePlan:
    language: str
    text: str
    persona: dict | None
    pcm: bytes
    rate: int
    engine: str


def _wav_to_pcm(data: bytes) -> tuple[bytes, int]:
    """WAV PCM 16 bit → (échantillons mono, débit). Un fichier stéréo garde le canal gauche."""
    with wave.open(io.BytesIO(data), "rb") as w:
        rate, channels, width = w.getframerate(), w.getnchannels(), w.getsampwidth()
        frames = w.readframes(w.getnframes())
    if width != 2:
        raise ValueError(f"WAV {width * 8} bit non pris en charge")
    if channels > 1:
        frames = b"".join(frames[i : i + 2] for i in range(0, len(frames), 2 * channels))
    return frames, rate


def _tts_pcm(text: str, language: str) -> tuple[bytes, int, str]:
    """Synthèse de secours (Gemini) quand aucune prise n'existe ; vide si la synthèse manque."""
    try:
        from app.voice import synthesize_speech

        wav, _mime, engine = synthesize_speech(text, language)
        pcm, rate = _wav_to_pcm(wav)
        return pcm, rate, engine
    except Exception as exc:  # noqa: BLE001
        logger.warning("Live : synthèse indisponible pour la réponse native (%s)", exc)
        return b"", 0, ""


def audible(plan: "LivePlan | None") -> "LivePlan | None":
    """Règle « jamais de réponse muette » : une réponse native sans aucun audio (ni prise,
    ni synthèse) n'est pas servie ; le tour reste au modèle, qui, lui, parle."""
    if plan is not None and not plan.pcm:
        logger.warning("Live : réponse native sans audio (%s), le tour reste au modèle", plan.engine or plan.language)
        return None
    return plan


def plan_for_faq(faq_id: str, user_id: str | None = None, language: str = "fang", balance: float | None = None) -> LivePlan | None:
    """Réponse native d'une FAQ du lot 1 désignée (par la correspondance phonétique ou le modèle audio)."""
    from app.assistant import canned_values
    from app.knowledge import DOCS

    doc = next((d for d in DOCS if d.source_type == "faq_lexicon" and d.doc_id == faq_id), None)
    if doc is None or not doc.content_fang.strip():
        return None
    persona = personas.as_payload(personas.for_language(language))
    rendered = canned_audio.render(doc.doc_id, canned_values(user_id, balance), language)
    if rendered:
        try:
            pcm, rate = _wav_to_pcm(base64.b64decode(rendered["audio_base64"]))
            return LivePlan(language, (rendered.get("text") or doc.content_fang).strip(), persona, pcm, rate, rendered["tts_engine"])
        except (ValueError, wave.Error) as exc:
            logger.warning("Réponse enregistrée illisible (%s) : synthèse", exc)
    pcm, rate, engine = _tts_pcm(doc.content_fang, language)
    return LivePlan(language, doc.content_fang.strip(), persona, pcm, rate, engine or f"{language}-synth")


def plan_for(utterance: str, user_id: str | None = None, language: str | None = None, balance: float | None = None) -> LivePlan | None:
    """Réponse native à servir à la place du modèle, ou None si le tour lui revient.

    `language` connue (correspondance phonétique, modèle audio) : on ne redétecte pas.
    """
    text = (utterance or "").strip()
    if not text:
        return None

    entry = fang_demo.match_entry(text)
    if entry is not None and language is None:
        from app.language_rules import is_literal_french

        if is_literal_french(text):
            # Règle voix 3 : « Je veux parler à Obiang », « Moussavou, bonjour » nomment
            # un personnage mais sont du français : le tour reste à AYEM.
            return None
    resolved = language
    if entry is None:
        from app.assistant import _presentation_entry
        from app.language import is_greeting_only
        from app.language_rules import resolve_language, without_assistant_name

        # Règle voix 3 : la langue vient de la source unique, comme en mode texte et
        # en tour vocal. `detect_language` seul envoyait « Bonjour Ayem » à OBIANG.
        resolved = language or resolve_language(text, "", detect_language(text))
        # Salutation native seule (fang, yipunu, myènè), nom de l'assistante compris
        # (« Mbolo Ayem », « Mbolwani ») : présentation enregistrée du personnage.
        if resolved in ("fang", "punu", "myene") and is_greeting_only(without_assistant_name(text)):
            entry = _presentation_entry(resolved)
    if entry is not None:
        persona = personas.as_payload(personas.for_language(entry.language))
        wav = fang_demo.recorded_wav(entry)
        if wav is not None:
            try:
                pcm, rate = _wav_to_pcm(wav.read_bytes())
                return LivePlan(entry.language, entry.answer, persona, pcm, rate, f"{entry.language}-cabine-wav")
            except (OSError, ValueError, wave.Error) as exc:
                logger.warning("Prise de cabine illisible (%s) : synthèse", exc)
        pcm, rate, engine = _tts_pcm(entry.answer, entry.language)
        return LivePlan(entry.language, entry.answer, persona, pcm, rate, engine or f"{entry.language}-tts")

    if resolved != "fang":
        return None
    from app.assistant import canned_values
    from app.knowledge import search

    hits = search(text, language="fang", limit=1)
    if not hits:
        return None
    doc, score = hits[0]
    if not doc.content_fang.strip() or doc.source_type != "faq_lexicon" or float(score) < 1.0:
        return None
    persona = personas.as_payload(personas.for_language("fang"))
    rendered = canned_audio.render(doc.doc_id, canned_values(user_id, balance), "fang")
    if rendered:
        try:
            pcm, rate = _wav_to_pcm(base64.b64decode(rendered["audio_base64"]))
            return LivePlan("fang", (rendered.get("text") or doc.content_fang).strip(), persona, pcm, rate, rendered["tts_engine"])
        except (ValueError, wave.Error) as exc:
            logger.warning("Réponse enregistrée illisible (%s) : synthèse", exc)
    pcm, rate, engine = _tts_pcm(doc.content_fang, "fang")
    return LivePlan("fang", doc.content_fang.strip(), persona, pcm, rate, engine or "fang-tts")


def messages(plan: LivePlan) -> list[dict]:
    """Suite de messages WebSocket qui remplace le tour du modèle."""
    from app.language import LANGUAGE_LABEL

    out: list[dict] = [
        {"type": "language", "lang": plan.language, "label": LANGUAGE_LABEL.get(plan.language, plan.language)},
        {"type": "persona", "persona": plan.persona},
        {"type": "transcript", "role": "assistant", "text": plan.text},
    ]
    if plan.pcm and plan.rate:
        mime = f"audio/pcm;rate={plan.rate}"
        for i in range(0, len(plan.pcm), _CHUNK_BYTES):
            out.append({"type": "audio", "data": base64.b64encode(plan.pcm[i : i + _CHUNK_BYTES]).decode("ascii"), "mime": mime, "engine": plan.engine})
    out.append({"type": "turn_complete"})
    return out


# ---------------------------------------------------------------------------
# Audio parlé pendant le Live : la transcription de Gemini écrit le fang en
# français approximatif (« sol le mouvement bleu »), inutilisable pour la
# correspondance. L'API découpe donc elle-même les phrases du client (énergie)
# et les reconnaît comme en mode tour : choix de FAQ par le modèle audio, puis
# Whisper sans langue imposée en secours, puis le LLM de rotation.
# ---------------------------------------------------------------------------

_SPEECH_RMS = int(os.getenv("LIVE_VAD_RMS") or "500")       # seuil 16 bit : parole
_MIN_SPEECH_MS = int(os.getenv("LIVE_VAD_MIN_SPEECH_MS") or "400")
_END_SILENCE_MS = int(os.getenv("LIVE_VAD_SILENCE_MS") or "700")
_MAX_UTTERANCE_MS = int(os.getenv("LIVE_VAD_MAX_MS") or "15000")


def rms16(pcm: bytes) -> float:
    """Niveau efficace d'un bloc PCM 16 bit mono."""
    if len(pcm) < 2:
        return 0.0
    samples = array.array("h")
    samples.frombytes(pcm[: len(pcm) - (len(pcm) % 2)])
    return math.sqrt(sum(x * x for x in samples) / len(samples)) if samples else 0.0


class EnergyVad:
    """Découpe le flux micro en phrases : parole d'au moins 400 ms, puis 700 ms de silence.

    `feed()` renvoie la phrase (PCM) quand elle se termine, sinon None. Une phrase
    trop longue est rendue telle quelle pour ne pas garder un tampon infini.
    """

    def __init__(self, rate: int = 16000) -> None:
        self.rate = rate
        self._buf = bytearray()
        self._speech_ms = 0.0
        self._silence_ms = 0.0

    @property
    def in_speech(self) -> bool:
        """Une phrase est-elle en cours (parole entendue, pas encore close) ?"""
        return self._speech_ms > 0

    def _ms(self, pcm: bytes) -> float:
        return len(pcm) / 2 / self.rate * 1000.0

    def feed(self, pcm: bytes) -> bytes | None:
        loud = rms16(pcm) >= _SPEECH_RMS
        ms = self._ms(pcm)
        if loud:
            self._speech_ms += ms
            self._silence_ms = 0.0
            self._buf.extend(pcm)
        elif self._speech_ms > 0:
            self._silence_ms += ms
            self._buf.extend(pcm)
        if self._speech_ms >= _MIN_SPEECH_MS and (
            self._silence_ms >= _END_SILENCE_MS or self._ms(bytes(self._buf)) >= _MAX_UTTERANCE_MS
        ):
            out = bytes(self._buf)
            self.reset()
            return out
        if self._speech_ms < _MIN_SPEECH_MS and self._silence_ms >= _END_SILENCE_MS:
            self.reset()  # bruit bref : on oublie
        return None

    def reset(self) -> None:
        self._buf = bytearray()
        self._speech_ms = 0.0
        self._silence_ms = 0.0


def pcm_to_wav(pcm: bytes, rate: int = 16000) -> bytes:
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm)
    return out.getvalue()


def plan_for_audio(wav: bytes, user_id: str | None = None, balance: float | None = None) -> LivePlan | None:
    """Reconnaissance d'une phrase parlée.

    1. Whisper sans langue imposée puis correspondance phonétique avec les
       questions natives connues : une seconde, aucun quota ;
    2. sinon, si la transcription ressemble à une langue native : choix direct de
       FAQ par le modèle audio Gemini, puis le LLM de rotation ;
    3. sinon None : le tour reste à Gemini (français, anglais).
    """
    from app import audio_faq, text_faq
    from app.routers.voice import _looks_vernacular
    from app.voice import transcribe_audio

    transcript = ""
    try:
        transcript, engine = transcribe_audio(wav, "live.wav", "fang")
        logger.info("Live audio : %s → %s", engine, masked(transcript))
    except Exception as exc:  # noqa: BLE001
        logger.warning("Live : transcription indisponible (%s)", exc)
    if transcript:
        from app.language import is_greeting_only
        from app.language_rules import is_literal_french, native_phonetic_match, without_assistant_name

        if is_literal_french(transcript):
            # Règle voix 3 : « Ayem, tu es là ? », « Je parle fang, mais répondez en
            # français » restent à AYEM, même si un signal large y voit du fang.
            logger.info("Live audio : français littéral, le tour reste au modèle")
            return None
        if is_greeting_only(without_assistant_name(transcript)):
            # « Mbolo Ayem » : présentation enregistrée du personnage, pas la fiche FAQ
            # la plus proche en phonétique (FQ-034, sans fichier, serait synthétisée).
            plan = plan_for(transcript, user_id, balance=balance)
            if plan is not None:
                return plan
        # Correspondance phonétique qui ne tient pas au seul nom « Ayem » (FQ-033 est très courte).
        pm = native_phonetic_match(transcript)
        if pm is not None:
            logger.info("Live audio : phonétique → %s (%.2f) %r", pm.faq_id, pm.ratio, pm.text[:50])
            plan = (plan_for_faq(pm.faq_id, user_id, pm.language, balance) if pm.faq_id.startswith("FQ-") else None) or plan_for(pm.text, user_id, pm.language, balance)
            if plan is not None:
                return plan
        if not _looks_vernacular(transcript):
            logger.info("Live audio : pas une langue native, le tour reste au modèle")
            return None
        plan = plan_for(transcript, user_id, balance=balance)
        if plan is not None:
            return plan
    if audio_faq.enabled():
        try:
            choice = audio_faq.choose_faq(wav, "audio/wav", "fang")
            logger.info("Live audio : modèle audio → %s (%.2f)", choice.faq_id or "aucune", choice.confidence)
            from app.language_rules import is_literal_french

            if choice.confident and choice.heard and is_literal_french(choice.heard):
                logger.info("Live audio : français entendu par le modèle audio, le tour reste à Ayem")
                return None
            if choice.confident:
                return plan_for_faq(choice.faq_id, user_id, balance=balance) or plan_for(audio_faq.question_for(choice.faq_id, "fang"), user_id, "fang", balance)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Live : choix direct de FAQ indisponible (%s)", exc)
    if transcript and text_faq.enabled():
        try:
            tchoice = text_faq.choose_faq([transcript], "fang")
            logger.info("Live audio : LLM → %s (%.2f)", tchoice.faq_id or "aucune", tchoice.confidence)
            if tchoice.faq_id and tchoice.confidence >= text_faq.min_confidence():
                return plan_for_faq(tchoice.faq_id, user_id, balance=balance) or plan_for(audio_faq.question_for(tchoice.faq_id, "fang"), user_id, "fang", balance)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Live : choix de FAQ par le LLM indisponible (%s)", exc)
    return None
    logger.info("Live audio : %s → %s", engine, masked(transcript))
    if not transcript or not _looks_vernacular(transcript):
        logger.info("Live audio : pas une langue native, le tour reste au modèle")
        return None
    from app import phonetic_match

    pm = phonetic_match.match(transcript)
    if pm is not None:
        logger.info("Live audio : phonétique → %s (%.2f) %r", pm.faq_id, pm.ratio, pm.text[:50])
        plan = (plan_for_faq(pm.faq_id, user_id, pm.language, balance) if pm.faq_id.startswith("FQ-") else None) or plan_for(pm.text, user_id, pm.language, balance)
        if plan is not None:
            return plan
    plan = plan_for(transcript, user_id, balance=balance)
    if plan is not None:
        return plan
    if text_faq.enabled():
        try:
            tchoice = text_faq.choose_faq([transcript], "fang")
            logger.info("Live audio : LLM → %s (%.2f)", tchoice.faq_id or "aucune", tchoice.confidence)
            if tchoice.faq_id and tchoice.confidence >= text_faq.min_confidence():
                return plan_for_faq(tchoice.faq_id, user_id, balance=balance) or plan_for(audio_faq.question_for(tchoice.faq_id, "fang"), user_id, "fang", balance)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Live : choix de FAQ par le LLM indisponible (%s)", exc)
    return None
