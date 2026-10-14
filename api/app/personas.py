"""Personnages d'Ayem par langue natale.

Ayem reste l'assistante ; quand elle répond dans une langue du Gabon, un
personnage secondaire prête sa voix et son visage : OBIANG pour le fang,
MOUSSAVOU pour le yipunu, IGONDJO pour le myènè. Le personnage est porté par la réponse (`persona`)
pour que l'interface affiche son avatar, et par `/health` pour savoir ce qui
est réellement disponible (présentation enregistrée ou non).

Ajouter une langue = ajouter un personnage ici, sa fiche de présentation dans
`knowledge/test_<langue>.json` (déclencheur « Mbolo <Nom> ») et son portrait
sous `web/public/avatars/` (`<id>.png` 512 px et `<id>-sm.png` 160 px).
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Persona:
    id: str
    name: str
    language: str
    label: str
    avatar: str
    presentation_audio_id: str


PERSONAS: dict[str, Persona] = {
    "obiang": Persona(
        id="obiang", name="OBIANG", language="fang", label="fang",
        avatar="/avatars/obiang.png", presentation_audio_id="obiang_presentation",
    ),
    "moussavou": Persona(
        id="moussavou", name="MOUSSAVOU", language="punu", label="yipunu",
        avatar="/avatars/moussavou.png", presentation_audio_id="moussavou_presentation",
    ),
    "igondjo": Persona(
        id="igondjo", name="IGONDJO", language="myene", label="myènè",
        avatar="/avatars/igondjo.png", presentation_audio_id="igondjo_presentation",
    ),
}

_BY_LANGUAGE = {p.language: p for p in PERSONAS.values()}


def for_language(language: str | None) -> Persona | None:
    """Personnage qui parle cette langue, ou None (français, anglais…)."""
    return _BY_LANGUAGE.get((language or "").strip().lower())


def as_payload(persona: Persona | None) -> dict | None:
    if persona is None:
        return None
    return {
        "id": persona.id,
        "name": persona.name,
        "language": persona.language,
        "label": persona.label,
        "avatar": persona.avatar,
    }


def status() -> list[dict]:
    """Pour /health : chaque personnage et si sa présentation a un audio."""
    from app import fang_demo

    out = []
    for p in PERSONAS.values():
        entry = next(
            (e for e in fang_demo.entries() if e.audio_id == p.presentation_audio_id),
            None,
        )
        wav = fang_demo.recorded_wav(entry) if entry else None
        out.append({
            **(as_payload(p) or {}),
            "presentation": bool(entry),
            "presentation_audio": bool(wav),
        })
    return out
