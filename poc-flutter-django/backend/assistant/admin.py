from django.contrib import admin

from assistant.models import ConversationSession, KnowledgeDocument, Message


@admin.register(KnowledgeDocument)
class KnowledgeDocumentAdmin(admin.ModelAdmin):
    list_display = ("title", "source_type", "language", "is_active", "updated_at")
    list_filter = ("source_type", "language", "is_active")
    search_fields = ("title", "content", "tags", "source_url")


class MessageInline(admin.TabularInline):
    model = Message
    extra = 0
    readonly_fields = ("role", "content", "language", "input_mode", "created_at")


@admin.register(ConversationSession)
class ConversationSessionAdmin(admin.ModelAdmin):
    list_display = ("session_id", "language", "created_at", "updated_at")
    search_fields = ("session_id",)
    inlines = [MessageInline]
