"""Agent recherche web Moov Assist — priorise les sources officielles Gabon Telecom / Moov."""

from __future__ import annotations

import logging
import os
import re
from dataclasses import dataclass
from html import unescape
from urllib.parse import unquote, urlparse

import httpx

logger = logging.getLogger(__name__)

# Domaines autorisés pour le grounding web (POC).
TRUSTED_HOSTS = (
    "moov-africa.ga",
    "www.moov-africa.ga",
    "moovmoney.ga",
    "www.moovmoney.ga",
    "gabontelecom.ga",
    "www.gabontelecom.ga",
)

USER_AGENT = "MoovAssistBot/0.2 (+support; moov-assist)"


@dataclass
class WebHit:
    title: str
    url: str
    snippet: str
    trusted: bool
    score: float
    provider: str


def _env_bool(name: str, default: bool = True) -> bool:
    raw = (os.getenv(name) or str(int(default))).strip().lower()
    return raw in {"1", "true", "yes", "on"}


def web_search_enabled() -> bool:
    return _env_bool("WEB_SEARCH_ENABLED", True)


def _is_trusted(url: str) -> bool:
    try:
        host = urlparse(url).netloc.lower().removeprefix("www.")
    except Exception:  # noqa: BLE001
        return False
    return any(host == h.removeprefix("www.") or host.endswith("." + h.removeprefix("www.")) for h in TRUSTED_HOSTS)


def _clean(text: str, limit: int = 600) -> str:
    text = unescape(re.sub(r"<[^>]+>", " ", text or ""))
    text = re.sub(r"\s+", " ", text).strip()
    return text[:limit]


def _ddg_html_search(query: str, limit: int = 5, timeout: float = 8.0) -> list[WebHit]:
    """Recherche DuckDuckGo HTML (sans clé API) — focus site Moov si possible."""
    hits: list[WebHit] = []
    # Deux passes : d'abord sites officiels, puis web général.
    queries = [
        f"site:moov-africa.ga OR site:moovmoney.ga {query}",
        f"Moov Africa Gabon Telecom {query}",
    ]
    seen: set[str] = set()
    with httpx.Client(timeout=timeout, follow_redirects=True, headers={"User-Agent": USER_AGENT}) as client:
        for q in queries:
            try:
                resp = client.get(
                    "https://html.duckduckgo.com/html/",
                    params={"q": q},
                )
                if resp.status_code >= 400:
                    continue
                html = resp.text
            except Exception as exc:  # noqa: BLE001
                logger.warning("DDG search failed: %s", exc)
                continue

            # Résultats : <a class="result__a" href="...">title</a> + snippet
            for block in re.finditer(
                r'class="result__a"[^>]*href="([^"]+)"[^>]*>(.*?)</a>.*?'
                r'class="result__snippet"[^>]*>(.*?)</(?:a|td|div)',
                html,
                flags=re.I | re.S,
            ):
                url = unescape(block.group(1)).strip()
                # DDG wrap : //duckduckgo.com/l/?uddg=<encoded>
                m = re.search(r"[?&]uddg=([^&]+)", url)
                if m:
                    url = unquote(m.group(1))
                title = _clean(block.group(2), 160)
                snippet = _clean(block.group(3), 420)
                if not url.startswith("http") or url in seen:
                    continue
                seen.add(url)
                trusted = _is_trusted(url)
                score = 1.2 if trusted else 0.55
                if trusted and any(k in (title + snippet).lower() for k in query.lower().split()[:4]):
                    score += 0.25
                hits.append(
                    WebHit(
                        title=title or url,
                        url=url,
                        snippet=snippet,
                        trusted=trusted,
                        score=score,
                        provider="duckduckgo",
                    )
                )
                if len(hits) >= limit * 2:
                    break
            if len([h for h in hits if h.trusted]) >= limit:
                break

    hits.sort(key=lambda h: h.score, reverse=True)
    return hits[:limit]


def _tavily_search(query: str, limit: int = 5, timeout: float = 10.0) -> list[WebHit]:
    api_key = (os.getenv("TAVILY_API_KEY") or "").strip()
    if not api_key:
        return []
    try:
        with httpx.Client(timeout=timeout) as client:
            resp = client.post(
                "https://api.tavily.com/search",
                json={
                    "api_key": api_key,
                    "query": f"Moov Africa Gabon Telecom {query}",
                    "search_depth": "basic",
                    "include_domains": [
                        "moov-africa.ga",
                        "www.moov-africa.ga",
                        "moovmoney.ga",
                        "www.moovmoney.ga",
                    ],
                    "max_results": limit,
                },
            )
            if resp.status_code >= 400:
                logger.warning("Tavily HTTP %s", resp.status_code)
                return []
            data = resp.json()
    except Exception as exc:  # noqa: BLE001
        logger.warning("Tavily search failed: %s", exc)
        return []

    hits: list[WebHit] = []
    for item in data.get("results") or []:
        url = str(item.get("url") or "")
        title = _clean(str(item.get("title") or ""), 160)
        snippet = _clean(str(item.get("content") or item.get("snippet") or ""), 500)
        if not url:
            continue
        trusted = _is_trusted(url)
        hits.append(
            WebHit(
                title=title or url,
                url=url,
                snippet=snippet,
                trusted=trusted,
                score=float(item.get("score") or (1.1 if trusted else 0.5)),
                provider="tavily",
            )
        )
    hits.sort(key=lambda h: h.score, reverse=True)
    return hits[:limit]


def _fetch_page_excerpt(url: str, timeout: float = 6.0) -> str:
    if not _is_trusted(url):
        return ""
    try:
        with httpx.Client(timeout=timeout, follow_redirects=True, headers={"User-Agent": USER_AGENT}) as client:
            resp = client.get(url)
            if resp.status_code >= 400:
                return ""
            text = re.sub(r"(?is)<script[^>]*>.*?</script>", " ", resp.text)
            text = re.sub(r"(?is)<style[^>]*>.*?</style>", " ", text)
            return _clean(text, 1200)
    except Exception as exc:  # noqa: BLE001
        logger.debug("Page fetch skip %s: %s", url, exc)
        return ""


def search_web(query: str, language: str = "fr", limit: int = 5) -> list[WebHit]:
    """Recherche web prioritaire — Tavily si dispo, sinon DuckDuckGo."""
    if not web_search_enabled():
        return []
    q = (query or "").strip()
    if len(q) < 2:
        return []

    hits = _tavily_search(q, limit=limit) or _ddg_html_search(q, limit=limit)

    # Enrichit les 2 meilleurs hits de confiance avec un extrait de page.
    enriched: list[WebHit] = []
    for i, hit in enumerate(hits):
        snippet = hit.snippet
        if hit.trusted and i < 2:
            excerpt = _fetch_page_excerpt(hit.url)
            if excerpt and len(excerpt) > len(snippet):
                snippet = excerpt
        enriched.append(
            WebHit(
                title=hit.title,
                url=hit.url,
                snippet=snippet,
                trusted=hit.trusted,
                score=hit.score,
                provider=hit.provider,
            )
        )
    return enriched


def format_web_knowledge(hits: list[WebHit], language: str = "fr") -> tuple[str, list[dict]]:
    if not hits:
        return "", []
    chunks: list[str] = []
    sources: list[dict] = []
    label = "Web (officiel)" if language != "en" else "Web (official)"
    for hit in hits:
        trust = "trusted" if hit.trusted else "untrusted"
        header = f"### {hit.title} ({label}, {trust})"
        body = hit.snippet or hit.title
        chunks.append(f"<web_document>\n{header}\nURL: {hit.url}\n{body}\n</web_document>")
        sources.append(
            {
                "title": hit.title,
                "source_type": "web",
                "source_url": hit.url,
                "score": round(hit.score, 3),
                "layer": "web",
                "intent": "",
                "category": "web_search",
                "trusted": hit.trusted,
                "provider": hit.provider,
            }
        )
    return "\n\n".join(chunks), sources
