from rest_framework import serializers


class ChatRequestSerializer(serializers.Serializer):
    message = serializers.CharField(required=False, allow_blank=True, default="")
    session_id = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    language = serializers.ChoiceField(
        choices=["fr", "en", "fan", "mye", "auto"],
        required=False,
        default="fr",
    )
    input_mode = serializers.ChoiceField(
        choices=["voice", "text"],
        required=False,
        default="voice",
    )

    def validate_language(self, value: str) -> str | None:
        if value == "auto":
            return None
        return value


class SpeechToTextSerializer(serializers.Serializer):
    transcript = serializers.CharField(required=False, allow_blank=True, default="")
    language = serializers.CharField(required=False, default="fr")
    audio = serializers.FileField(required=False, allow_null=True)


class TextToSpeechSerializer(serializers.Serializer):
    text = serializers.CharField()
    language = serializers.CharField(required=False, default="fr")
    return_audio = serializers.BooleanField(required=False, default=True)


class VoiceTurnSerializer(serializers.Serializer):
    audio = serializers.FileField()
    session_id = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    language = serializers.ChoiceField(
        choices=["fr", "en", "fan", "mye", "auto"],
        required=False,
        default="fr",
    )

    def validate_language(self, value: str) -> str | None:
        if value == "auto":
            return None
        return value
