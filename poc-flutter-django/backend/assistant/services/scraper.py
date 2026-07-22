"""Collecte légère depuis le site Moov Africa Gabon (POC)."""

from __future__ import annotations

import logging
from urllib.parse import urljoin

import requests
from bs4 import BeautifulSoup
from django.conf import settings

from assistant.models import KnowledgeDocument

logger = logging.getLogger(__name__)

DEFAULT_PATHS = [
    "/",
    "/particulier",
    "/Pages/bons-plans-et-promotions.aspx",
    "/particulier/mobile/services/Forfaits_voix/Pages/Heures-liberte.aspx",
]

SOCIAL_HINTS = [
    ("Facebook Moov Africa Gabon", "https://www.facebook.com/MoovAfricaGabonTelecom"),
    ("X / Twitter Moov Africa Gabon", "https://twitter.com/MoovAfricaGabon"),
    ("LinkedIn Moov Africa", "https://www.linkedin.com/company/moov-africa"),
    ("YouTube Moov Africa Gabon", "https://www.youtube.com/@MoovAfricaGabon"),
]


def fetch_page(url: str, timeout: int = 12) -> str | None:
    try:
        resp = requests.get(
            url,
            timeout=timeout,
            headers={
                "User-Agent": "MoovAssistBot/0.1 (+poc; contact@moov-assist.local)",
                "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.5",
            },
        )
        if resp.status_code >= 400:
            logger.warning("Fetch failed %s -> %s", url, resp.status_code)
            return None
        return resp.text
    except requests.RequestException as exc:
        logger.warning("Fetch error %s: %s", url, exc)
        return None


def extract_text(html: str) -> str:
    soup = BeautifulSoup(html, "lxml")
    for tag in soup(["script", "style", "noscript", "svg"]):
        tag.decompose()
    text = " ".join(soup.get_text(" ", strip=True).split())
    return text[:4000]


def upsert_document(
    *,
    title: str,
    content: str,
    source_type: str,
    source_url: str = "",
    tags: str = "",
    content_en: str = "",
) -> KnowledgeDocument:
    doc, created = KnowledgeDocument.objects.update_or_create(
        title=title,
        source_url=source_url or "",
        defaults={
            "content": content,
            "content_en": content_en,
            "source_type": source_type,
            "tags": tags,
            "language": "fr",
            "is_active": True,
        },
    )
    return doc


def sync_website(paths: list[str] | None = None) -> dict:
    base = settings.MOOV_SITE_URL.rstrip("/")
    paths = paths or DEFAULT_PATHS
    created = 0
    updated = 0
    failed = 0

    for path in paths:
        url = urljoin(base + "/", path.lstrip("/")) if path != "/" else base + "/"
        html = fetch_page(url)
        if not html:
            failed += 1
            continue
        text = extract_text(html)
        if len(text) < 80:
            failed += 1
            continue
        title = f"Page Moov — {path if path != '/' else 'accueil'}"
        before = KnowledgeDocument.objects.filter(title=title, source_url=url).exists()
        upsert_document(
            title=title,
            content=text,
            source_type="website",
            source_url=url,
            tags="moov site web gabon telecom",
        )
        if before:
            updated += 1
        else:
            created += 1

    # Métadonnées réseaux sociaux (liens publics — contenu dynamique non scrapé ici)
    for name, url in SOCIAL_HINTS:
        upsert_document(
            title=name,
            content=(
                f"Moov Africa Gabon Telecom est présent sur {name.split()[0]}. "
                f"Suivez les actualités, promotions et annonces sur {url}. "
                "Pour une assistance immédiate, composez le 222 depuis un mobile Moov."
            ),
            content_en=(
                f"Moov Africa Gabon Telecom is on {name.split()[0]}. "
                f"Follow news and promotions at {url}. "
                "For immediate support, dial 222 from a Moov mobile."
            ),
            source_type="social",
            source_url=url,
            tags="social facebook twitter linkedin youtube actualites",
        )

    return {"created": created, "updated": updated, "failed": failed, "base": base}
