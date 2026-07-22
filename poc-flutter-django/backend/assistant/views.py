from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView
from django.conf import settings

from assistant.serializers import (
    ChatRequestSerializer,
    SpeechToTextSerializer,
    TextToSpeechSerializer,
    VoiceTurnSerializer,
)
from assistant.services.chat import chat
from assistant.services.language import language_catalog
from assistant.services.llm_router import available_providers
from assistant.services.scraper import sync_website
from assistant.services.voice_pipeline import (
    synthesize_speech,
    transcribe_audio,
    voice_turn,
)
import base64


class HealthView(APIView):
    authentication_classes = []
    permission_classes = []

    def get(self, request):
        providers = available_providers()
        voice_mode = settings.VOICE_MODE
        if voice_mode == "auto":
            voice_mode = "live" if settings.GEMINI_API_KEY else "turn"
        return Response(
            {
                "status": "ok",
                "service": "moov-assist",
                "voice_default": True,
                "voice_mode": voice_mode,
                "live_ws": "/ws/live",
                "llm_providers": providers,
                "languages": language_catalog(),
            }
        )


class LanguagesView(APIView):
    authentication_classes = []
    permission_classes = []

    def get(self, request):
        return Response({"languages": language_catalog()})


class ChatView(APIView):
    authentication_classes = []
    permission_classes = []

    def post(self, request):
        ser = ChatRequestSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        result = chat(
            data.get("message", ""),
            session_id=data.get("session_id") or None,
            language=data.get("language"),
            input_mode=data.get("input_mode", "voice"),
        )
        return Response(result)


class SpeechToTextView(APIView):
    """STT serveur (Groq Whisper) ou echo du transcript client."""

    authentication_classes = []
    permission_classes = []

    def post(self, request):
        ser = SpeechToTextSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        transcript = (ser.validated_data.get("transcript") or "").strip()
        language = ser.validated_data.get("language", "fr")
        audio = ser.validated_data.get("audio")

        if transcript:
            return Response(
                {
                    "transcript": transcript,
                    "language": language,
                    "engine": "client",
                }
            )

        if audio:
            try:
                raw = audio.read()
                text, engine = transcribe_audio(raw, getattr(audio, "name", "audio.webm"), language)
                return Response(
                    {
                        "transcript": text,
                        "language": language,
                        "engine": engine,
                    }
                )
            except Exception as exc:  # noqa: BLE001
                return Response(
                    {
                        "transcript": "",
                        "language": language,
                        "engine": "error",
                        "message": str(exc),
                    },
                    status=status.HTTP_502_BAD_GATEWAY,
                )

        return Response(
            {"detail": "Fournir 'transcript' ou 'audio'."},
            status=status.HTTP_400_BAD_REQUEST,
        )


class TextToSpeechView(APIView):
    """TTS natif Gemini (audio génératif) avec fallback métadonnées client."""

    authentication_classes = []
    permission_classes = []

    def post(self, request):
        ser = TextToSpeechSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        text = ser.validated_data["text"]
        language = ser.validated_data.get("language", "fr")
        locale = {"fr": "fr-FR", "en": "en-US", "fan": "fr-FR", "mye": "fr-FR"}.get(
            language, "fr-FR"
        )
        want_audio = bool(ser.validated_data.get("return_audio", True))

        payload = {
            "text": text,
            "language": language,
            "locale": locale,
            "speak": True,
            "estimated_duration_ms": max(1200, int(len(text) * 55)),
            "engine": "client_tts",
            "audio_base64": "",
            "audio_mime": "",
        }

        if want_audio and settings.GEMINI_API_KEY:
            try:
                wav, mime, engine = synthesize_speech(text, language)
                payload.update(
                    {
                        "engine": engine,
                        "audio_base64": base64.b64encode(wav).decode("ascii"),
                        "audio_mime": mime,
                    }
                )
            except Exception as exc:  # noqa: BLE001
                payload["message"] = f"TTS natif indisponible: {exc}"

        return Response(payload)


class VoiceTurnView(APIView):
    """Tour vocal near-instant : audio → Whisper → LLM rotatif → TTS Gemini natif."""

    authentication_classes = []
    permission_classes = []

    def post(self, request):
        ser = VoiceTurnSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        audio = ser.validated_data["audio"]
        try:
            result = voice_turn(
                audio.read(),
                filename=getattr(audio, "name", "audio.webm") or "audio.webm",
                session_id=ser.validated_data.get("session_id") or None,
                language=ser.validated_data.get("language"),
            )
            return Response(result)
        except Exception as exc:  # noqa: BLE001
            return Response(
                {"detail": str(exc)},
                status=status.HTTP_502_BAD_GATEWAY,
            )


class SyncKnowledgeView(APIView):
    authentication_classes = []
    permission_classes = []

    def post(self, request):
        result = sync_website()
        return Response({"ok": True, **result})
