#!/usr/bin/env python3
"""Génère le PowerPoint « Histoire d'Obone » au langage visuel Kimba Connect 2026."""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.util import Emu, Inches, Pt

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "web" / "public" / "brand" / "story"
OUT = ROOT / "docs" / "Moov-Assist-Histoire-Obone.pptx"
CACHE = ROOT / "docs" / ".pptx-assets"

NAVY = RGBColor(0x0B, 0x1F, 0x33)
NAVY2 = RGBColor(0x13, 0x2A, 0x42)
CARD = RGBColor(0x10, 0x1C, 0x2E)
ORANGE = RGBColor(0xFF, 0x6A, 0x00)
WHITE = RGBColor(0xF4, 0xF7, 0xFB)
MUTED = RGBColor(0x9B, 0xB0, 0xC3)
FOOT = RGBColor(0x6D, 0x80, 0x94)
INK = RGBColor(0x0B, 0x1F, 0x33)

W = Inches(13.333)
H = Inches(7.5)
FONT = "Calibri"


def _set_run(run, size, *, bold=False, color=WHITE, italic=False):
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.italic = italic
    run.font.color.rgb = color
    run.font.name = FONT
    run.font.east_asian = FONT


def add_text(shape, text, size, *, bold=False, color=WHITE, align=PP_ALIGN.LEFT, italic=False, anchor=MSO_ANCHOR.TOP):
    tf = shape.text_frame
    tf.clear()
    tf.word_wrap = True
    tf.auto_size = None
    tf.margin_left = Inches(0.08)
    tf.margin_right = Inches(0.08)
    tf.margin_top = Inches(0.04)
    tf.margin_bottom = Inches(0.04)
    try:
        tf._txBody.bodyPr.set("anchor", {MSO_ANCHOR.TOP: "t", MSO_ANCHOR.MIDDLE: "ctr", MSO_ANCHOR.BOTTOM: "b"}[anchor])
    except Exception:
        pass
    p = tf.paragraphs[0]
    p.alignment = align
    run = p.add_run()
    run.text = text
    _set_run(run, size, bold=bold, color=color, italic=italic)
    return tf


def add_runs(shape, parts, *, align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.TOP):
    """parts: list of (text, size, bold, color, italic)."""
    tf = shape.text_frame
    tf.clear()
    tf.word_wrap = True
    tf.margin_left = Inches(0.08)
    tf.margin_right = Inches(0.08)
    tf.margin_top = Inches(0.04)
    tf.margin_bottom = Inches(0.04)
    try:
        tf._txBody.bodyPr.set("anchor", {MSO_ANCHOR.TOP: "t", MSO_ANCHOR.MIDDLE: "ctr", MSO_ANCHOR.BOTTOM: "b"}[anchor])
    except Exception:
        pass
    p = tf.paragraphs[0]
    p.alignment = align
    for text, size, bold, color, italic in parts:
        run = p.add_run()
        run.text = text
        _set_run(run, size, bold=bold, color=color, italic=italic)
    return tf


def fill_shape(shape, color, *, line=None, line_w=Pt(1.25)):
    shape.fill.solid()
    shape.fill.fore_color.rgb = color
    if line is None:
        shape.line.fill.background()
    else:
        shape.line.color.rgb = line
        shape.line.width = line_w


def round_rect(slide, l, t, w, h, color, *, adj=0.12, line=None):
    sh = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, l, t, w, h)
    try:
        sh.adjustments[0] = adj
    except Exception:
        pass
    fill_shape(sh, color, line=line)
    return sh


def pill(slide, l, t, w, h, text, *, fill=ORANGE, color=INK, size=11, bold=True):
    sh = round_rect(slide, l, t, w, h, fill, adj=0.5)
    add_text(sh, text, size, bold=bold, color=color, align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE)
    return sh


def no_line_oval(slide, l, t, w, h, *, fill=None, line=ORANGE, line_w=Pt(1.5)):
    sh = slide.shapes.add_shape(MSO_SHAPE.OVAL, l, t, w, h)
    if fill is None:
        sh.fill.background()
    else:
        sh.fill.solid()
        sh.fill.fore_color.rgb = fill
    if line is None:
        sh.line.fill.background()
    else:
        sh.line.color.rgb = line
        sh.line.width = line_w
    return sh


def webp_to_png(name: str, max_w: int = 1280) -> Path:
    CACHE.mkdir(parents=True, exist_ok=True)
    src = SRC / f"{name}.webp"
    dest = CACHE / f"{name}.png"
    im = Image.open(src).convert("RGB")
    if im.width > max_w:
        ratio = max_w / im.width
        im = im.resize((max_w, int(im.height * ratio)), Image.Resampling.LANCZOS)
    im.save(dest, "PNG", optimize=True)
    return dest


def rounded_png(name: str, radius=40) -> Path:
    src = webp_to_png(name, 1100)
    dest = CACHE / f"{name}-round.png"
    im = Image.open(src).convert("RGBA")
    w, h = im.size
    mask = Image.new("L", (w, h), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, w - 1, h - 1), radius=radius, fill=255)
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    out.paste(im, mask=mask)
    out.save(dest, "PNG", optimize=True)
    return dest


def circle_png(name: str, size=640) -> Path:
    src = webp_to_png(name)
    dest = CACHE / f"{name}-circle.png"
    im = Image.open(src).convert("RGBA")
    w, h = im.size
    side = min(w, h)
    im = im.crop(((w - side) // 2, (h - side) // 2, (w + side) // 2, (h + side) // 2))
    im = im.resize((size, size), Image.Resampling.LANCZOS)
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, size - 1, size - 1), fill=255)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(im, mask=mask)
    ring = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(ring)
    d.ellipse((8, 8, size - 9, size - 9), outline=(255, 106, 0, 255), width=18)
    Image.alpha_composite(out, ring).save(dest, "PNG", optimize=True)
    return dest


def new_slide(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    bg = slide.background
    fill = bg.fill
    fill.solid()
    fill.fore_color.rgb = NAVY
    # Halo décoratif (cercles larges, comme le pitch)
    no_line_oval(slide, Inches(8.6), Inches(-2.4), Inches(7.2), Inches(7.2), fill=NAVY2, line=None)
    no_line_oval(slide, Inches(-1.8), Inches(4.6), Inches(5.4), Inches(5.4), fill=NAVY2, line=None)
    return slide


def chrome(slide, badge: str, number: str):
    pill(slide, Inches(0.42), Inches(0.28), Inches(2.55), Inches(0.36), badge.upper(), size=10)
    brand = round_rect(slide, Inches(8.55), Inches(0.30), Inches(4.35), Inches(0.34), NAVY, adj=0.1)
    add_runs(
        brand,
        [
            ("B-THE AGENT  ", 10, True, WHITE, False),
            ("|  OGOOUÉ AI", 10, True, ORANGE, False),
        ],
        align=PP_ALIGN.RIGHT,
        anchor=MSO_ANCHOR.MIDDLE,
    )
    left = slide.shapes.add_textbox(Inches(0.42), Inches(7.12), Inches(7.4), Inches(0.26))
    add_text(left, "PITCH 5 MINUTES  ·  MOOV MONEY GABON", 9, color=FOOT, bold=True)
    right = slide.shapes.add_textbox(Inches(8.4), Inches(7.12), Inches(4.5), Inches(0.26))
    add_text(right, f"CONFIDENTIEL  ·  2026  ·  {number}", 9, color=FOOT, bold=True, align=PP_ALIGN.RIGHT)


def picture_panel(slide, png: Path, caption: str):
    slide.shapes.add_picture(str(png), Inches(7.35), Inches(1.05), Inches(5.5), Inches(5.55))
    cap = pill(slide, Inches(7.52), Inches(6.18), Inches(2.55), Inches(0.28), caption.upper(), fill=CARD, color=WHITE, size=9)
    fill_shape(cap, CARD, line=ORANGE, line_w=Pt(1))
    add_text(cap, caption.upper(), 9, bold=True, color=WHITE, align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE)


def title_box(slide, text, *, top=1.05, height=1.35):
    sh = slide.shapes.add_textbox(Inches(0.42), Inches(top), Inches(6.7), Inches(height))
    add_text(sh, text, 28, bold=True, color=WHITE)
    return sh


def body_box(slide, text, *, top=2.5, height=1.7):
    sh = slide.shapes.add_textbox(Inches(0.42), Inches(top), Inches(6.7), Inches(height))
    add_text(sh, text, 15, color=MUTED)
    return sh


def quote_bar(slide, text, *, top=4.35):
    sh = round_rect(slide, Inches(0.42), Inches(top), Inches(6.7), Inches(1.05), CARD, adj=0.1, line=ORANGE)
    add_runs(
        sh,
        [
            ("La promesse.  ", 13, True, ORANGE, False),
            (text, 13, False, WHITE, False),
        ],
        anchor=MSO_ANCHOR.MIDDLE,
    )


def chips(slide, items, *, top=4.55):
    x = Inches(0.42)
    for item in items:
        w = Inches(0.22 * max(len(item), 8) + 0.35)
        pill(slide, x, Inches(top), w, Inches(0.34), item.upper(), fill=CARD, color=WHITE, size=10)
        x = Emu(x + w + Inches(0.12))


def build():
    CACHE.mkdir(parents=True, exist_ok=True)
    prs = Presentation()
    prs.slide_width = W
    prs.slide_height = H

    # ── 01 Couverture ──────────────────────────────────────────────
    s = new_slide(prs)
    chrome(s, "Kimba Connect 2026", "01")
    t = s.shapes.add_textbox(Inches(0.42), Inches(1.05), Inches(7.0), Inches(0.55))
    add_text(t, "MOOV ASSIST", 36, bold=True)
    t2 = s.shapes.add_textbox(Inches(0.42), Inches(1.55), Inches(7.0), Inches(0.55))
    add_text(t2, "L’histoire d’Obone", 32, bold=True, color=ORANGE)
    tag = s.shapes.add_textbox(Inches(0.42), Inches(2.18), Inches(7.0), Inches(0.42))
    add_runs(
        tag,
        [
            ("IA utile.  Action réelle.  ", 20, True, ORANGE, False),
            ("Impact local.", 20, True, WHITE, False),
        ],
    )
    lead = s.shapes.add_textbox(Inches(0.42), Inches(2.68), Inches(6.9), Inches(1.15))
    add_text(
        lead,
        "De Bitam à Cocotier, une bachelière rallie Libreville. Ayem, l’assistante de Moov Assist, transforme une galère en parcours de service Moov Africa Gabon Telecom.",
        15,
        color=MUTED,
    )
    labels = [("BESOIN", 0.42), ("RÉPONSE", 2.55), ("CONFIANCE", 4.68)]
    for i, (lab, x) in enumerate(labels):
        box = round_rect(s, Inches(x), Inches(4.05), Inches(1.92), Inches(0.48), CARD, adj=0.18, line=RGBColor(0x1E, 0x3A, 0x55))
        add_text(box, lab, 12, bold=True, color=WHITE, align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE)
        if i < 2:
            chev = s.shapes.add_textbox(Inches(x + 1.92), Inches(4.10), Inches(0.22), Inches(0.40))
            add_text(chev, "›", 18, bold=True, color=ORANGE, align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE)
    cons = round_rect(s, Inches(0.42), Inches(4.78), Inches(6.7), Inches(1.55), CARD, adj=0.08, line=RGBColor(0x1E, 0x3A, 0x55))
    add_runs(
        cons,
        [
            ("CONSORTIUM\n", 10, True, ORANGE, False),
            ("B-THE AGENT SARL  ×  OGOOUÉ AI\n", 16, True, WHITE, False),
            ("Ancrage métier Mobile Money et e-banking · Conception et industrialisation de systèmes d’IA · Libreville, Gabon", 12, False, MUTED, False),
        ],
        anchor=MSO_ANCHOR.MIDDLE,
    )
    # Orbits + portrait
    cx, cy, d = Inches(9.55), Inches(1.55), Inches(4.55)
    no_line_oval(s, cx, cy, d, d, line=ORANGE, line_w=Pt(1.25))
    no_line_oval(s, cx + Inches(0.42), cy + Inches(0.42), d - Inches(0.84), d - Inches(0.84), line=ORANGE, line_w=Pt(1.25))
    no_line_oval(s, cx + Inches(0.84), cy + Inches(0.84), d - Inches(1.68), d - Inches(1.68), line=ORANGE, line_w=Pt(1.5))
    portrait = circle_png("obone-cover")
    s.shapes.add_picture(str(portrait), cx + Inches(1.18), cy + Inches(1.18), Inches(2.2), Inches(2.2))
    sats = [
        (cx + Inches(1.95), cy - Inches(0.05)),
        (cx + d - Inches(0.28), cy + Inches(1.85)),
        (cx + Inches(1.95), cy + d - Inches(0.28)),
        (cx - Inches(0.12), cy + Inches(1.85)),
    ]
    for lx, ly in sats:
        no_line_oval(s, lx, ly, Inches(0.42), Inches(0.42), fill=NAVY2, line=ORANGE)

    # ── 02 Départ ──────────────────────────────────────────────────
    s = new_slide(prs)
    chrome(s, "02 · Le départ", "02")
    title_box(s, "Bitam. Le bac en poche,\nLibreville devant elle.")
    body_box(
        s,
        "Obone, jeune fille de Bitam, nouvellement bachelière, se déplace à Libreville pour passer des concours et finaliser son dossier auprès des services des bourses et stages.\n\nSes parents cultivateurs ne pouvant l’accompagner l’ont aidée à embarquer dans un bus. Sa grande cousine Chimène, de Zolendé, de passage en ville, devait la récupérer à l’agence de Bessieux.",
        top=2.55,
        height=2.35,
    )
    chips(s, ["Bitam", "Concours", "Bourses"])
    picture_panel(s, rounded_png("obone-bitam"), "Bitam · Woleu-Ntem")

    # ── 03 Attente ─────────────────────────────────────────────────
    s = new_slide(prs)
    chrome(s, "03 · L’attente", "03")
    title_box(s, "Trois heures de retard.\nBessieux est vide.")
    body_box(
        s,
        "Malheureusement pour Obone, le bus a une grosse crevaison. Elle arrive à l’agence trois heures plus tard : Chimène, impatiente, est déjà partie.\n\nAprès avoir informé ses parents, elle doit rallier Cocotier seule, en taxi sécurisé — ce qui exige une connexion internet.",
        top=2.55,
        height=1.7,
    )
    quote_bar(s, "Sans connexion, pas de taxi sûr. La data devient la condition de sa sécurité.")
    picture_panel(s, rounded_png("obone-bessieux"), "Agence Bessieux · Libreville")

    # ── 04 Blocage ─────────────────────────────────────────────────
    s = new_slide(prs)
    chrome(s, "04 · Le blocage", "04")
    title_box(s, "Sans data, pas de taxi.\nPas de taxi, pas de Cocotier.")
    body_box(
        s,
        "Elle décide de commander un taxi sécurisé depuis son téléphone Android. Tout le processus nécessite une connexion internet.\n\nMamadou, l’épicier du quartier — encore appelé « le Malien » — ne peut pas l’aider. Le besoin n’est pas une intelligence artificielle. C’est un forfait, tout de suite.",
        top=2.55,
        height=1.85,
    )
    chips(s, ["Android", "Taxi sécurisé", "Data"], top=4.7)
    picture_panel(s, rounded_png("obone-quartier"), "Quartier · sans data")

    # ── 05 Ayem ────────────────────────────────────────────────────
    s = new_slide(prs)
    chrome(s, "05 · Ayem", "05")
    title_box(s, "Une voix. Un forfait.\nUn chemin.")
    body_box(
        s,
        "Ayem, l’assistante de la plateforme Moov Assist, assiste Obone dans plusieurs actions avec le service de l’opérateur Moov Africa Gabon Telecom.\n\nAprès l’achat de data internet, Obone rejoint sa famille de manière sécurisée. Elle parvient à acheter le forfait adapté pour se mouvoir dans la ville, joindre les siens, et mener ses transactions financières avec ses parents.",
        top=2.55,
        height=2.15,
    )
    chips(s, ["Forfait data", "Voix", "Moov Assist"], top=4.85)
    picture_panel(s, rounded_png("obone-ayem"), "Ayem · Moov Assist")

    # ── 06 Agir ────────────────────────────────────────────────────
    s = new_slide(prs)
    chrome(s, "06 · Agir", "06")
    title_box(s, "Se mouvoir, joindre les siens,\ntransférer l’argent.", height=1.2)
    body_box(
        s,
        "Un parcours unifié, du premier mot jusqu’à la confirmation — forfait, mobilité, argent des parents.",
        top=2.35,
        height=0.7,
    )
    steps = [
        ("01", "DATA", "Forfait adapté, acheté depuis le téléphone Android."),
        ("02", "TAXI", "Course sécurisée jusqu’à Cocotier."),
        ("03", "MOOV MONEY", "Transactions encadrées avec ses parents."),
    ]
    for i, (n, title, text) in enumerate(steps):
        x = Inches(0.42 + i * 2.25)
        card = round_rect(s, x, Inches(3.15), Inches(2.12), Inches(2.55), CARD, adj=0.08, line=RGBColor(0x1E, 0x3A, 0x55))
        add_runs(
            card,
            [
                (f"{n}\n", 16, True, ORANGE, False),
                (f"{title}\n", 14, True, WHITE, False),
                (text, 12, False, MUTED, False),
            ],
        )
    picture_panel(s, rounded_png("obone-taxi"), "Cocotier · taxi sécurisé")

    # ── 07 Confiance ───────────────────────────────────────────────
    s = new_slide(prs)
    chrome(s, "07 · Confiance", "07")
    title_box(s, "Quand Ayem ne peut pas,\nun conseiller prend la main.")
    body_box(
        s,
        "Une relation de confiance s’établit entre Obone et Ayem. Lorsqu’elle n’est pas en mesure de la prendre en charge, Ayem passe intelligemment la main à un conseiller humain, dès sa prise de poste.\n\nAucune escalade n’est jamais dissimulée.",
        top=2.55,
        height=1.7,
    )
    quote_bar(s, "L’IA assiste. Les contrôles décident. Un humain reste accessible à tout instant.")
    picture_panel(s, rounded_png("obone-confiance"), "Escalade humaine")

    # ── 08 Impact ──────────────────────────────────────────────────
    s = new_slide(prs)
    chrome(s, "08 · L’impact", "08")
    title_box(s, "Obone est ravie. Le service\nest diligent. L’IT ne gaspille rien.")
    body_box(
        s,
        "La plus-value ici : Obone est ravie et le service commercial est diligent. Le service IT a déployé une solution d’une efficacité redoutable, sans gaspiller de ressources. L’impact est direct sur les chiffres de l’entreprise.",
        top=2.55,
        height=1.15,
    )
    metrics = [
        ("Cliente", "Obone ravie"),
        ("Commercial", "Service diligent"),
        ("IT", "Efficace, sobre"),
        ("Entreprise", "Impact sur les chiffres"),
    ]
    for i, (val, lab) in enumerate(metrics):
        col, row = i % 2, i // 2
        x = Inches(0.42 + col * 3.35)
        y = Inches(3.85 + row * 1.15)
        card = round_rect(s, x, y, Inches(3.2), Inches(1.02), CARD, adj=0.1, line=RGBColor(0x1E, 0x3A, 0x55))
        add_runs(
            card,
            [(f"{val}\n", 16, True, WHITE, False), (lab, 12, False, MUTED, False)],
            anchor=MSO_ANCHOR.MIDDLE,
        )
    picture_panel(s, rounded_png("obone-impact"), "Impact local")

    prs.core_properties.title = "Moov Assist — L’histoire d’Obone"
    prs.core_properties.author = "B-The Agent SARL × Ogooué AI"
    prs.core_properties.subject = "Kimba Connect 2026 · parcours client Obone × Ayem"
    prs.core_properties.category = "Pitch"
    OUT.parent.mkdir(parents=True, exist_ok=True)
    prs.save(OUT)
    print(OUT)


if __name__ == "__main__":
    build()
