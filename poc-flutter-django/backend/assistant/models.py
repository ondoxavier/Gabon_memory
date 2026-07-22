from django.db import models


class KnowledgeDocument(models.Model):
    """Chunk de connaissance issu du site / réseaux sociaux Moov Africa."""

    SOURCE_CHOICES = [
        ("website", "Site web"),
        ("social", "Réseaux sociaux"),
        ("faq", "FAQ interne"),
        ("manual", "Saisie manuelle"),
    ]

    title = models.CharField(max_length=255)
    content = models.TextField()
    content_en = models.TextField(blank=True, default="")
    source_type = models.CharField(max_length=32, choices=SOURCE_CHOICES, default="faq")
    source_url = models.URLField(blank=True, default="")
    tags = models.CharField(max_length=255, blank=True, default="")
    language = models.CharField(max_length=16, default="fr")
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at"]

    def __str__(self) -> str:
        return self.title


class ConversationSession(models.Model):
    session_id = models.CharField(max_length=64, unique=True, db_index=True)
    language = models.CharField(max_length=16, default="fr")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self) -> str:
        return self.session_id


class Message(models.Model):
    ROLE_CHOICES = [
        ("user", "Utilisateur"),
        ("assistant", "Assistant"),
        ("system", "Système"),
    ]

    session = models.ForeignKey(
        ConversationSession, on_delete=models.CASCADE, related_name="messages"
    )
    role = models.CharField(max_length=16, choices=ROLE_CHOICES)
    content = models.TextField()
    language = models.CharField(max_length=16, default="fr")
    input_mode = models.CharField(max_length=16, default="voice")  # voice | text
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at"]
