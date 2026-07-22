import json
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand

from assistant.models import KnowledgeDocument
from assistant.services.scraper import sync_website


class Command(BaseCommand):
    help = "Charge la FAQ Moov Africa et synchronise (optionnel) le site web."

    def add_arguments(self, parser):
        parser.add_argument(
            "--sync-web",
            action="store_true",
            help="Tente aussi un scrape léger du site moov-africa.ga",
        )

    def handle(self, *args, **options):
        seed_path = Path(settings.KNOWLEDGE_DIR) / "seed_faq.json"
        if not seed_path.exists():
            self.stderr.write(f"Fichier introuvable: {seed_path}")
            return

        data = json.loads(seed_path.read_text(encoding="utf-8"))
        count = 0
        for item in data:
            KnowledgeDocument.objects.update_or_create(
                title=item["title"],
                source_url=item.get("source_url", ""),
                defaults={
                    "content": item["content"],
                    "content_en": item.get("content_en", ""),
                    "source_type": item.get("source_type", "faq"),
                    "tags": item.get("tags", ""),
                    "language": "fr",
                    "is_active": True,
                },
            )
            count += 1

        self.stdout.write(self.style.SUCCESS(f"{count} documents FAQ chargés."))

        if options["sync_web"]:
            result = sync_website()
            self.stdout.write(self.style.SUCCESS(f"Sync web: {result}"))
