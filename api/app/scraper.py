"""Collecte légère du site officiel Moov Money (moovmoney.ga) + réseaux sociaux.

Le RAG et l'assistant vocal s'appuient sur moovmoney.ga, site de Moov Money SA ;
le portail opérateur moov-africa.ga n'est plus la source par défaut.
"""

from __future__ import annotations

import json
import logging
import os
import re
import tempfile
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin
from urllib.request import Request, urlopen

logger = logging.getLogger(__name__)

KNOWLEDGE_DIR = Path(__file__).resolve().parents[1] / "knowledge"
SCRAPED = KNOWLEDGE_DIR / "scraped.json"

DEFAULT_BASE = os.getenv("MOOV_SITE_URL", "https://moovmoney.ga").rstrip("/")

# Pages usagers de moovmoney.ga (menu Client, Services, Grille tarifaire, Contact).
DEFAULT_PATHS = [
    "/",
    "/client/",
    "/devenir-client/",
    "/services-de-base/",
    "/nos-services/",
    "/grille-tarifaire-client/",
    "/payxpress-client/",
    "/moov-money-online-client/",
    "/moov-money-banking/",
    "/services/interoperabilite-gimacpay/",
    "/verification-de-numero/",
    "/contact/",
    "/marchand/",
    "/revendeur/",
]

SOCIAL_HINTS = [
    # Compte référencé sur moovmoney.ga
    ("Instagram Moov Africa Gabon", "https://instagram.com/moovafrica_gabon"),
    ("Facebook Moov Africa Gabon", "https://www.facebook.com/MoovAfricaGabonTelecom"),
    ("X / Twitter Moov Africa Gabon", "https://twitter.com/MoovAfricaGabon"),
    ("LinkedIn Moov Africa", "https://www.linkedin.com/company/moov-africa"),
    ("YouTube Moov Africa Gabon", "https://www.youtube.com/@MoovAfricaGabon"),
]

# Balises ignorées : le menu du site est répété trois fois par page et
# saturerait le texte utile.
_SKIP_TAGS = {"script", "style", "noscript", "svg", "nav", "header", "footer"}


class _TextExtractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self._chunks: list[str] = []
        self._skip = 0
        self.title = ""
        self._in_title = False

    def handle_starttag(self, tag: str, attrs) -> None:  # noqa: ANN001
        if tag in _SKIP_TAGS:
            self._skip += 1
        if tag == "title":
            self._in_title = True

    def handle_endtag(self, tag: str) -> None:
        if tag in _SKIP_TAGS and self._skip:
            self._skip -= 1
        if tag == "title":
            self._in_title = False

    def handle_data(self, data: str) -> None:
        if self._in_title and not self.title:
            self.title = " ".join(data.split())
            return
        if self._skip:
            return
        text = data.strip()
        if text:
            self._chunks.append(text)

    def text(self) -> str:
        return " ".join(self._chunks)


def fetch_page(url: str, timeout: int = 12) -> str | None:
    try:
        req = Request(
            url,
            headers={
                "User-Agent": "MoovAssistBot/0.1 (+poc; contact@moov-assist.local)",
                "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.5",
            },
        )
        with urlopen(req, timeout=timeout) as resp:  # noqa: S310
            charset = resp.headers.get_content_charset() or "utf-8"
            return resp.read().decode(charset, errors="replace")
    except Exception as exc:  # noqa: BLE001
        logger.warning("Fetch error %s: %s", url, exc)
        return None


def extract_title(html: str) -> str:
    match = re.search(r"(?is)<title[^>]*>(.*?)</title>", html)
    if not match:
        return ""
    title = " ".join(re.sub(r"(?is)<[^>]+>", " ", match.group(1)).split())
    # « Grille Tarifaire client - Moov Money » → « Grille Tarifaire client »
    return re.split(r"\s+[-–|]\s+", title)[0].strip()


def extract_text(html: str) -> str:
    parser = _TextExtractor()
    try:
        parser.feed(html)
    except Exception:  # noqa: BLE001
        # Fallback regex si HTML mal formé
        cleaned = re.sub(r"(?is)<(script|style|noscript|nav|header|footer).*?>.*?</\1>", " ", html)
        cleaned = re.sub(r"(?is)<[^>]+>", " ", cleaned)
        return " ".join(cleaned.split())[:4000]
    return " ".join(parser.text().split())[:4000]


def sync_website(paths: list[str] | None = None, base: str | None = None) -> dict:
    base_url = (base or DEFAULT_BASE).rstrip("/")
    paths = paths or DEFAULT_PATHS
    docs: list[dict] = []
    created = 0
    failed = 0

    for path in paths:
        url = base_url + "/" if path == "/" else urljoin(base_url + "/", path.lstrip("/"))
        html = fetch_page(url)
        if not html:
            failed += 1
            continue
        # Neutralisation dès la collecte : une page compromise (consigne cachée,
        # caractères invisibles, lien tiers) n'entre jamais telle quelle au corpus.
        from app.guardrails import sanitize_corpus_text

        text = sanitize_corpus_text(extract_text(html), max_len=4000)
        if len(text) < 80:
            failed += 1
            continue
        page_title = extract_title(html) or (path.strip("/").replace("-", " ") or "accueil")
        docs.append(
            {
                "title": f"Moov Money — {page_title}",
                "content": text,
                "content_en": "",
                "tags": "moov money site officiel moovmoney.ga gabon",
                "source_url": url,
                "source_type": "website",
            }
        )
        created += 1

    for name, url in SOCIAL_HINTS:
        docs.append(
            {
                "title": name,
                "content": (
                    f"Moov Money (Moov Africa Gabon) est présent sur {name.split()[0]}. "
                    f"Suivez les actualités, promotions et annonces sur {url}. "
                    "Le site officiel reste moovmoney.ga. "
                    "Pour une assistance immédiate, composez le 222 depuis un mobile Moov."
                ),
                "content_en": (
                    f"Moov Money (Moov Africa Gabon) is on {name.split()[0]}. "
                    f"Follow news and promotions at {url}. "
                    "The official website is moovmoney.ga. "
                    "For immediate support, dial 222 from a Moov mobile."
                ),
                "tags": "social instagram facebook twitter linkedin youtube actualites",
                "source_url": url,
                "source_type": "social",
                # Hors périmètre des réponses françaises et anglaises (knowledge.in_scope).
                "scope": "external",
            }
        )

    if created == 0:
        raise RuntimeError(
            "Synchronisation refusée : aucune page officielle valide n’a été récupérée"
        )
    if any(not item.get("title") or len(item.get("content", "")) < 40 for item in docs):
        raise RuntimeError("Synchronisation refusée : corpus invalide")

    KNOWLEDGE_DIR.mkdir(parents=True, exist_ok=True)
    # Publication atomique : une collecte interrompue ne remplace jamais le corpus actif.
    fd, temp_name = tempfile.mkstemp(
        prefix="scraped-", suffix=".json", dir=KNOWLEDGE_DIR
    )
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as temp:
            json.dump(docs, temp, ensure_ascii=False, indent=2)
            temp.flush()
            os.fsync(temp.fileno())
        Path(temp_name).replace(SCRAPED)
    finally:
        Path(temp_name).unlink(missing_ok=True)
    return {
        "base": base_url,
        "website_pages": created,
        "social": len(SOCIAL_HINTS),
        "failed": failed,
        "total_docs": len(docs),
        "path": str(SCRAPED),
    }
