from django.urls import path

from assistant.views import (
    ChatView,
    HealthView,
    LanguagesView,
    SpeechToTextView,
    SyncKnowledgeView,
    TextToSpeechView,
    VoiceTurnView,
)

urlpatterns = [
    path("health/", HealthView.as_view(), name="health"),
    path("languages/", LanguagesView.as_view(), name="languages"),
    path("chat/", ChatView.as_view(), name="chat"),
    path("stt/", SpeechToTextView.as_view(), name="stt"),
    path("tts/", TextToSpeechView.as_view(), name="tts"),
    path("voice/turn/", VoiceTurnView.as_view(), name="voice-turn"),
    path("knowledge/sync/", SyncKnowledgeView.as_view(), name="knowledge-sync"),
]
