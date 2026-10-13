"""Worker LiveKit : appels téléphoniques (trunk SIP) → Ayem.

Processus séparé de l'API HTTP. Il se connecte au projet LiveKit
(`LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`), attend qu'une règle
de dispatch place un appelant dans une salle, puis lance une session vocale
avec les mêmes consignes, le même corpus et les mêmes outils que le mode Live
navigateur (`app.live_ws`).

Paliers de voix, dans l'ordre, sur la même ligne et avec l'historique conservé :

1. Gemini Live (natif audio) ;
2. modèle temps réel OpenAI, si `OPENAI_API_KEY` ;
3. pipeline découpé : Whisper (Groq / OpenAI / LiveKit) → LLM (Groq, Cerebras,
   Mistral, OpenAI, avec repli automatique) → OpenAI ou LiveKit.

La bascule se déclenche sur une erreur non récupérable du modèle ou sur un
silence prolongé en état « réflexion » (`TELEPHONY_STALL_SECONDS`). Un son
discret couvre les temps de réflexion (`TELEPHONY_THINKING_SOUND`).

Contrôles : chaque phrase de l'appelant est jugée sur sa transcription finale ;
chaque réplique du modèle l'est « au mieux », une fois versée à l'historique,
quand une partie de l'audio a pu être entendue. Ce n'est pas un coupe-circuit
garanti : un dérapage est interrompu puis remplacé par la formule de refus.

Lancement :

    cd api && .venv/bin/python -m app.telephony_livekit dev     # local
    cd api && .venv/bin/python -m app.telephony_livekit start   # production
"""

from __future__ import annotations

import asyncio
import logging
import os
from pathlib import Path
from typing import Any, Callable

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]
load_dotenv(ROOT / ".env")
load_dotenv(Path(__file__).resolve().parents[1] / ".env")

from livekit import rtc  # noqa: E402
from livekit.agents import (  # noqa: E402
    Agent,
    AgentServer,
    AgentSession,
    AgentStateChangedEvent,
    APIConnectOptions,
    AudioConfig,
    BackgroundAudioPlayer,
    BuiltinAudioClip,
    CloseEvent,
    ConversationItemAddedEvent,
    ErrorEvent,
    JobContext,
    JobProcess,
    RunContext,
    UserInputTranscribedEvent,
    cli,
    inference,
    llm as lk_llm,
    stt as lk_stt,
    tts as lk_tts,
)
from livekit.agents.llm import function_tool  # noqa: E402
from livekit.agents.voice.events import CloseReason  # noqa: E402
from livekit.plugins import google  # noqa: E402

from app import telephony  # noqa: E402
from app.live_ws import live_temperature  # noqa: E402
from app.logsafe import safe  # noqa: E402
from app.knowledge import reload_docs  # noqa: E402
from app.language import LANGUAGE_LABEL, VERNACULAR_LANGS, detect_language  # noqa: E402

logger = logging.getLogger("moov.telephony")

AGENT_NAME = (os.getenv("LIVEKIT_AGENT_NAME") or "").strip()

# Gemini : décision rapide. Par défaut LiveKit retente 3 fois × 10 s, soit une
# demi-minute de silence au téléphone avant l'erreur définitive.
GEMINI_CONN = APIConnectOptions(max_retry=1, retry_interval=1.0, timeout=8.0)


def _gemini_voice(language: str) -> str:
    explicit = (os.getenv("GEMINI_LIVE_VOICE") or "").strip()
    if explicit:
        return explicit
    if language == "en":
        return (os.getenv("GEMINI_LIVE_VOICE_EN") or "Kore").strip() or "Kore"
    return "Aoede"


def _gemini_model() -> str:
    return (os.getenv("GEMINI_LIVE_MODEL") or "gemini-2.5-flash-native-audio-preview-12-2025").strip()


def _lang_code(language: str) -> str:
    return "en-US" if language == "en" else "fr-FR"


def _stt_lang(language: str) -> str:
    return "en" if language == "en" else "fr"


class AyemPhoneAgent(Agent):
    """Ayem au téléphone : consignes Live + addendum canal, outils métier.

    Le même agent sert à tous les paliers : seuls `llm`, `stt`, `tts` changent.
    """

    def __init__(
        self,
        language: str,
        user_id: str | None,
        instructions: str,
        *,
        chat_ctx: lk_llm.ChatContext | None = None,
        tier_label: str = "gemini",
        resumed: bool = False,
    ) -> None:
        # `instructions` est calculé hors boucle audio (RAG synchrone) par l'entrypoint.
        super().__init__(instructions=instructions, chat_ctx=chat_ctx)
        self.language = language
        self.user_id = user_id
        self.tier_label = tier_label
        self.resumed = resumed

    async def on_enter(self) -> None:
        if self.resumed:
            self.session.generate_reply(
                instructions=telephony.resume_instruction(self.language, self.tier_label)
            )
        else:
            self.session.generate_reply(instructions=telephony.greeting_instruction(self.language))

    @function_tool
    async def rechercher_information(self, context: RunContext, question: str) -> str:
        """Cherche dans la documentation Moov Money officielle avant de répondre
        à une question sur les frais, les procédures, les plafonds ou les services.

        Args:
            question: La question du client, reformulée en français simple.
        """
        block = await asyncio.to_thread(telephony.knowledge_lookup, question, self.language, self.user_id)
        return block or "Aucune information trouvée dans le corpus : dis-le et propose un conseiller."

    @function_tool
    async def preparer_operation(self, context: RunContext, demande: str) -> str:
        """Prépare une opération Moov Money (solde, envoi, retrait, facture)
        pour le client connecté, sans l'exécuter. À appeler dès que le client
        demande une opération ou son solde.

        Args:
            demande: La demande du client telle qu'il l'a formulée.
        """
        msg = await asyncio.to_thread(telephony.money_check, demande, self.user_id, self.language)
        return msg or "Aucune opération identifiée : demande une précision au client."

    @function_tool
    async def suivre_reclamation(self, context: RunContext, demande: str) -> str:
        """Donne le statut d'une réclamation existante ou ouvre un dossier
        quand le client signale un problème ou demande un conseiller.

        Args:
            demande: Ce que le client demande, avec la référence s'il en donne une.
        """
        msg = await asyncio.to_thread(telephony.ticket_check, demande, self.user_id, self.language)
        return msg or "Aucune réclamation trouvée : propose d'ouvrir un dossier si le client le souhaite."


# --- Paliers de voix ----------------------------------------------------------

TierFactory = Callable[[], dict[str, Any]]


def _build_stt(names: list[str], language: str) -> lk_stt.STT | None:
    parts: list[lk_stt.STT] = []
    for name in names:
        try:
            if name == "groq":
                from livekit.plugins import groq

                parts.append(
                    groq.STT(
                        model=(os.getenv("GROQ_STT_MODEL") or "whisper-large-v3-turbo").strip(),
                        language=_stt_lang(language),
                    )
                )
            elif name == "openai":
                from livekit.plugins import openai

                parts.append(openai.STT(model="whisper-1", language=_stt_lang(language)))
            elif name == "livekit":
                parts.append(inference.STT("deepgram/nova-3", language="multi"))
        except Exception:  # noqa: BLE001
            logger.warning("STT %s indisponible", name, exc_info=True)
    if not parts:
        return None
    return parts[0] if len(parts) == 1 else lk_stt.FallbackAdapter(parts)


def _build_llm(names: list[str]) -> lk_llm.LLM | None:
    parts: list[lk_llm.LLM] = []
    for name in names:
        try:
            if name == "groq":
                from livekit.plugins import groq

                parts.append(groq.LLM(model=(os.getenv("GROQ_MODEL") or "openai/gpt-oss-120b").strip()))
            elif name == "cerebras":
                from livekit.plugins import openai

                parts.append(
                    openai.LLM.with_cerebras(
                        model=(os.getenv("CEREBRAS_MODEL") or "gpt-oss-120b").strip(),
                        api_key=os.getenv("CEREBRAS_API_KEY"),
                    )
                )
            elif name == "mistral":
                from livekit.plugins import openai

                parts.append(
                    openai.LLM(
                        model=(os.getenv("MISTRAL_MODEL") or "mistral-small-latest").strip(),
                        api_key=os.getenv("MISTRAL_API_KEY"),
                        base_url="https://api.mistral.ai/v1",
                    )
                )
            elif name == "openai":
                from livekit.plugins import openai

                parts.append(openai.LLM(model=(os.getenv("OPENAI_MODEL") or "gpt-4o-mini").strip()))
            elif name == "livekit":
                parts.append(inference.LLM("openai/gpt-4.1-mini"))
        except Exception:  # noqa: BLE001
            logger.warning("LLM %s indisponible", name, exc_info=True)
    if not parts:
        return None
    return parts[0] if len(parts) == 1 else lk_llm.FallbackAdapter(parts, attempt_timeout=8.0)


def _build_tts(names: list[str], language: str) -> lk_tts.TTS | None:
    parts: list[lk_tts.TTS] = []
    for name in names:
        try:
            if name == "openai":
                from livekit.plugins import openai

                parts.append(openai.TTS(voice="alloy"))
            elif name == "livekit":
                parts.append(inference.TTS("cartesia/sonic-3", language=_stt_lang(language)))
        except Exception:  # noqa: BLE001
            logger.warning("TTS %s indisponible", name, exc_info=True)
    if not parts:
        return None
    return parts[0] if len(parts) == 1 else lk_tts.FallbackAdapter(parts)


def build_tiers(language: str, vad: Any) -> list[tuple[str, TierFactory]]:
    """Fabriques de sessions, du palier préféré au palier de dernier recours."""
    tiers: list[tuple[str, TierFactory]] = []
    api_key = (os.getenv("GEMINI_API_KEY") or "").strip()
    if api_key:
        from google.genai import types

        def gemini() -> dict[str, Any]:
            return {
                "llm": google.realtime.RealtimeModel(
                    model=_gemini_model(),
                    voice=_gemini_voice(language),
                    language=_lang_code(language),
                    api_key=api_key,
                    # Température basse et explicite, comme le Live navigateur.
                    temperature=live_temperature(),
                    conn_options=GEMINI_CONN,
                    # Fenêtre glissante : évite l'épuisement du contexte sur un long appel.
                    context_window_compression=types.ContextWindowCompressionConfig(
                        trigger_tokens=24000,
                        sliding_window=types.SlidingWindow(target_tokens=12000),
                    ),
                )
            }

        tiers.append(("gemini", gemini))

    plan = telephony.fallback_plan()
    if "openai" in plan["realtime"]:
        from livekit.plugins import openai

        def openai_rt() -> dict[str, Any]:
            return {"llm": openai.realtime.GPTLiveModel(voice="marin")}

        tiers.append(("openai-realtime", openai_rt))

    if telephony.pipeline_available(plan):

        def pipeline() -> dict[str, Any]:
            return {
                "stt": _build_stt(plan["stt"], language),
                "llm": _build_llm(plan["llm"]),
                "tts": _build_tts(plan["tts"], language),
                "vad": vad,
            }

        tiers.append(("pipeline", pipeline))
    return tiers


# --- Son de réflexion et veille de silence -----------------------------------

def _thinking_source(raw: str) -> Any:
    clip = getattr(BuiltinAudioClip, raw.upper(), None)
    return clip if clip is not None else raw


class ThinkingSound:
    """Joue un son discret après `delay` s de réflexion, coupé dès qu'Ayem parle."""

    def __init__(self, player: BackgroundAudioPlayer, cfg: dict[str, Any]) -> None:
        self._player = player
        self._audio = AudioConfig(
            _thinking_source(str(cfg["source"])),
            volume=float(cfg["volume"]),
            fade_in=0.2,
            fade_out=0.3,
        )
        self._delay = float(cfg["delay"])
        self._timer: asyncio.TimerHandle | None = None
        self._handle: Any = None

    def on_state(self, ev: AgentStateChangedEvent) -> None:
        loop = asyncio.get_event_loop()
        if ev.new_state == "thinking":
            if self._timer:
                self._timer.cancel()
            self._timer = loop.call_later(self._delay, self._start)
        else:
            if self._timer:
                self._timer.cancel()
                self._timer = None
            self._stop()

    def _start(self) -> None:
        self._timer = None
        if self._handle and not self._handle.done():
            return
        try:
            self._handle = self._player.play(self._audio, loop=True)
        except Exception:  # noqa: BLE001
            logger.debug("son de réflexion indisponible", exc_info=True)

    def _stop(self) -> None:
        if self._handle and not self._handle.done():
            self._handle.stop()
        self._handle = None


# --- Entrée ---------------------------------------------------------------------

def prewarm(proc: JobProcess) -> None:
    """VAD chargé une fois par processus (pipeline de repli)."""
    try:
        from livekit.plugins import silero

        proc.userdata["vad"] = silero.VAD.load()
    except Exception:  # noqa: BLE001
        logger.warning("VAD Silero indisponible : pipeline de repli sans VAD", exc_info=True)
        proc.userdata["vad"] = None


server = AgentServer(setup_fnc=prewarm)


async def run_call(ctx: JobContext, language: str, user_id: str | None) -> None:
    """Enchaîne les paliers sur la même ligne jusqu'au raccroché."""
    tiers = build_tiers(language, ctx.proc.userdata.get("vad"))
    if not tiers:
        logger.error("Aucun fournisseur vocal configuré : appel refusé")
        return
    logger.info("Paliers disponibles : %s", [name for name, _ in tiers])

    instructions = await asyncio.to_thread(telephony.call_instructions, language, user_id)
    history: lk_llm.ChatContext | None = None
    sound_cfg = telephony.thinking_sound_config()
    stall = telephony.stall_seconds()

    for index, (name, factory) in enumerate(tiers):
        try:
            components = factory()
        except Exception:  # noqa: BLE001
            logger.warning("Palier %s inconstructible, suivant", name, exc_info=True)
            continue
        if not components.get("llm"):
            logger.warning("Palier %s sans modèle, suivant", name)
            continue

        session = AgentSession(**components)
        closed: asyncio.Future[CloseEvent] = asyncio.get_running_loop().create_future()
        stalled = {"flag": False}
        stall_timer: dict[str, asyncio.TimerHandle | None] = {"h": None}

        def _on_close(ev: CloseEvent, _fut=closed) -> None:
            if not _fut.done():
                _fut.set_result(ev)

        def _on_error(ev: ErrorEvent, _name=name) -> None:
            logger.warning(
                "Erreur %s sur le palier %s (récupérable=%s) : %s",
                ev.error.type,
                _name,
                ev.error.recoverable,
                safe(getattr(ev.error, "error", ev.error))[:300],
            )

        def _stall_fire(_session=session, _name=name) -> None:
            stalled["flag"] = True
            logger.warning("Palier %s muet depuis %.0f s : bascule", _name, stall)
            asyncio.ensure_future(_session.aclose())

        def _on_state(ev: AgentStateChangedEvent) -> None:
            loop = asyncio.get_event_loop()
            if stall_timer["h"]:
                stall_timer["h"].cancel()
                stall_timer["h"] = None
            if ev.new_state == "thinking":
                stall_timer["h"] = loop.call_later(stall, _stall_fire)

        def _on_user_transcript(ev: UserInputTranscribedEvent, _session=session) -> None:
            if not ev.is_final or not ev.transcript.strip():
                return
            detected = detect_language(ev.transcript)
            if detected in VERNACULAR_LANGS:
                logger.info("Langue détectée : %s", LANGUAGE_LABEL.get(detected, detected))
            # Contrôle d'entrée : une phrase refusée n'est pas traitée par le modèle,
            # qui reçoit à la place la consigne de dire la formule de refus.
            refusal = telephony.screen_caller_turn(ev.transcript, language, ctx.room.name, user_id)
            if refusal:
                try:
                    _session.interrupt()
                    _session.generate_reply(instructions=refusal)
                except Exception:  # noqa: BLE001
                    logger.warning("Refus téléphonique non remis", exc_info=True)

        def _on_item(ev: ConversationItemAddedEvent, _session=session) -> None:
            """Contrôle de sortie « au mieux » : la réplique est jugée dès qu'elle est versée
            à l'historique, quand une partie de l'audio a déjà pu être entendue. Ce
            n'est pas un coupe-circuit garanti : un dérapage est interrompu puis
            remplacé par la formule de refus du catalogue."""
            item = getattr(ev, "item", None)
            if getattr(item, "role", "") != "assistant":
                return
            text = getattr(item, "text_content", "") or ""
            refusal = telephony.screen_agent_reply(text, language, user_id, instructions, ctx.room.name)
            if refusal:
                try:
                    _session.interrupt()
                    _session.generate_reply(instructions=refusal)
                except Exception:  # noqa: BLE001
                    logger.warning("Coupe-circuit téléphonique non appliqué", exc_info=True)

        session.on("close", _on_close)
        session.on("error", _on_error)
        session.on("agent_state_changed", _on_state)
        session.on("user_input_transcribed", _on_user_transcript)
        session.on("conversation_item_added", _on_item)

        player: BackgroundAudioPlayer | None = None
        thinking: ThinkingSound | None = None
        if sound_cfg:
            player = BackgroundAudioPlayer()
            thinking = ThinkingSound(player, sound_cfg)
            session.on("agent_state_changed", thinking.on_state)

        # Reprise seulement si le client a déjà échangé : sinon salutation normale.
        has_history = bool(history and any(it.type == "message" for it in history.items))
        agent = AyemPhoneAgent(
            language,
            user_id,
            instructions,
            chat_ctx=history if has_history else None,
            tier_label=name,
            resumed=has_history,
        )
        logger.info("Palier %s : démarrage%s", name, " (reprise)" if history else "")
        try:
            await session.start(agent=agent, room=ctx.room)
            if player:
                await player.start(room=ctx.room, agent_session=session)
            ev = await closed
        except Exception:  # noqa: BLE001
            logger.warning("Palier %s : échec au démarrage", name, exc_info=True)
            ev = CloseEvent(error=None, reason=CloseReason.ERROR)
        finally:
            if stall_timer["h"]:
                stall_timer["h"].cancel()
            if player:
                try:
                    await player.aclose()
                except Exception:  # noqa: BLE001
                    pass
        logger.info("Palier %s terminé : %s | usage %s", name, ev.reason, session.usage)

        failed = ev.reason == CloseReason.ERROR or stalled["flag"]
        if not failed:
            return  # raccroché, fin de tâche ou arrêt volontaire
        if index == len(tiers) - 1:
            logger.error("Dernier palier en échec : la ligne reste sans voix")
            return
        history = session.history.copy(
            exclude_function_call=True, exclude_instructions=True, exclude_handoff=True
        )
        logger.warning("Bascule %s → %s", name, tiers[index + 1][0])


@server.rtc_session(agent_name=AGENT_NAME)
async def entrypoint(ctx: JobContext) -> None:
    ctx.log_context_fields = {"room": ctx.room.name}
    language = telephony.call_language()

    participant = await ctx.wait_for_participant()
    user_id: str | None = None
    if participant.kind == rtc.ParticipantKind.PARTICIPANT_KIND_SIP:
        attrs = dict(participant.attributes)
        logger.info("Appel SIP entrant %s", telephony.describe_call(attrs))
        user_id = telephony.caller_user_id(attrs.get("sip.phoneNumber"))
    else:
        logger.info("Participant non SIP : %s", participant.identity)
        user_id = telephony.caller_user_id(None)
    # Le numéro présenté n'est pas une preuve d'identité : hors démonstration
    # explicite (TELEPHONY_DEMO_MODE=1), aucun portefeuille n'est chargé.
    logger.info(
        "Portefeuille rattaché à l'appel : %s",
        "oui (démonstration)" if user_id else "non (questions générales et conseiller)",
    )

    await run_call(ctx, language, user_id)


if __name__ == "__main__":
    reload_docs()
    cli.run_app(server)
