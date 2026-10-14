"""Outils Moov Money (simulation) : proposer une opération, jamais l’exécuter.

Le débit n’a lieu qu’après saisie du PIN dans la modal USSD côté client.
Le PIN ne transite pas ici.
"""

from __future__ import annotations

import re
from typing import Any

from app import mock_accounts as accounts
from app import sandbox_data
from app.language import frame_reply

ActionType = str  # transfer | cash_out | airtime | bill

_SPOKEN_PIN = re.compile(
    r"(?i)\b(pin|code secret|code moov(?: money)?)\b.{0,16}\d{4}",
)
_CASHOUT = re.compile(
    r"(?i)\b(retrait|retirer|cash[\s-]?out|agence agr|point agr|"
    r"point de vente|matricule|agent moov)\b",
)
# Matricules type M001 / M0001 / MXXXA — pas les mots FR (« mes », « maman », …).
# « M 0001 » ou « M-0001 » (dictée) se lisent aussi ; voir `is_matricule`.
_MATRICULE = re.compile(r"\bM(?:[\s-]?\d{2,6}|[A-Z0-9]{2,6})\b", re.I)
_MATRICULE_STOP = frozenset(
    {
        "mes",
        "mon",
        "mai",
        "moi",
        "mot",
        "mec",
        "mur",
        "mis",
        "max",
        "mac",
        "map",
        "mad",
        "man",
        "men",
        "met",
        "mer",
        "mal",
        "mas",
        "mat",
    }
)
_ELECTRIC = re.compile(
    r"\b(compteur|seeg)\b|"
    r"\b(électricité|electricite|lumière|lumiere)\b.{0,24}"
    r"\b(payer|acheter|achat|facture|recharger|régler|regler)\b|"
    r"\b(payer|acheter|achat|facture|recharger|régler|regler)\b.{0,24}"
    r"\b(électricité|electricite|lumière|lumiere|seeg)\b",
    re.I,
)
_REUSE = re.compile(
    r"(?i)\b(récent|recent|dernier|dernière|derniere|habitude|historique|"
    r"même|meme|déjà|deja|enregistré|enregistre)\b",
)
_METER_RUN = re.compile(r"\d(?:[\s.\u00a0-]*\d){8,12}")
_TRANSFER = re.compile(
    r"(?i)\b(envoyer|envoi|transfert|transf[eéè]r\w*|virement|vire[rz]?|envoie|"
    r"argent (à|a) (mes )?(parents?|papa|koumba))\b",
)
_PURCHASE = re.compile(
    r"(?i)\b(acheter|achète|achete|achat|recharge[rz]?|payer|"
    r"je (veux|voudrais) (un |une )?(pass|forfait|airtime|crédit|credit))\b",
)
_PASS_DATA = re.compile(r"(?i)\bpass\s*data\b|\bforfait\s*data\b|\bpass\s*internet\b|\b(?:forfait|pass)\b|\bdata\b|\binternet\b")
# Recharge de crédit ou forfait data, pour soi ou pour un contact (« 1000 de crédit à maman »).
_TOPUP = re.compile(r"(?i)\b(crédit|credit|recharge[rz]?|recharger|unités|unites|airtime)\b")
_BILL = re.compile(r"(?i)\b(facture|seeg|canal\+|startimes|trésor|tresor)\b")
# Numéro gabonais de 8 ou 9 chiffres ; jamais collé au nombre suivant (« au 06223344 7500 »
# n'est pas le 062233447 suivi de 500 francs).
_PHONE = re.compile(r"(?:\+?241[\s.-]*)?(0[1-7](?:[\s.-]*\d){6,7})(?!\d)")
_AMOUNT = re.compile(
    r"(?i)(\d{1,3}(?:[\s.\u00a0]\d{3})+|\d{3,7})\s*(?:fcfa|xaf|f(?:cfa)?)?",
)

_BILL_PROVIDERS = {
    "seeg": "SEEG",
    "canal": "Canal+",
    "canal+": "Canal+",
    "startimes": "Startimes",
    "gabon telecom": "Gabon Telecom",
    "trésor": "Trésor Public",
    "tresor": "Trésor Public",
}


def looks_like_cash(text: str) -> bool:
    t = text or ""
    if _CASHOUT.search(t):
        return True
    code = _extract_matricule(t)
    if code and (_AMOUNT.search(t) or _CASHOUT.search(t) or _REUSE.search(t)):
        return True
    return False


def looks_like_electric(text: str) -> bool:
    return bool(_ELECTRIC.search(text or ""))


def looks_like_money(text: str) -> bool:
    t = text or ""
    if looks_like_cash(t) or _TRANSFER.search(t) or _PURCHASE.search(t):
        return True
    if _BILL.search(t) or looks_like_electric(t):
        return True
    if _PHONE.search(t) and _AMOUNT.search(t) and re.search(r"(?i)\b(à|a|au|vers|pour)\b", t):
        return True
    return False


def classify_money(text: str) -> str | None:
    t = text or ""
    if not looks_like_money(t):
        return None
    if _SPOKEN_PIN.search(t):
        return "money"
    if _CASHOUT.search(t):
        return "money"
    if _TRANSFER.search(t):
        return "money"
    if _PURCHASE.search(t):
        return "money"
    return "money"


def resolve_contact(user_id: str | None, query: str) -> dict[str, str] | None:
    needle = (query or "").strip().lower()
    if not needle:
        return None
    want = _CONTACT_SYNONYMS.get(needle, needle)
    for row in accounts.list_beneficiaries(user_id):
        alias = str(row.get("alias") or "").lower()
        name = str(row.get("displayName") or "").lower()
        if want in {alias, name} or needle in {alias, name}:
            return {
                "alias": str(row.get("alias") or ""),
                "displayName": str(row.get("displayName") or row.get("alias") or ""),
                "phone": str(row.get("phone") or ""),
            }
    return None


def list_agencies() -> list[dict[str, Any]]:
    return sandbox_data.agencies()


def is_matricule(value: str) -> bool:
    raw = re.sub(r"[\s-]", "", (value or "").strip())
    if not raw or raw.lower() in _MATRICULE_STOP:
        return False
    if not re.fullmatch(r"M[A-Z0-9]{2,6}", raw, re.I):
        return False
    # M001, M0001… : un chiffre au moins. Sans chiffre, seulement un code réellement
    # connu (MXXXA) : « maman », « merci », « Michel » ne sont pas des marchands.
    if re.search(r"\d", raw):
        return True
    known = {str(a.get("matricule") or "").upper() for a in list_agencies()}
    return raw.upper() in known


def resolve_agency(query: str) -> dict[str, Any] | None:
    needle = (query or "").strip()
    if not needle:
        return None
    upper = needle.upper()
    lower = needle.lower()
    for agency in list_agencies():
        matricule = str(agency.get("matricule") or "").upper()
        if matricule and matricule == upper:
            return agency
        aliases = [str(a).lower() for a in (agency.get("aliases") or [])]
        name = str(agency.get("name") or "").lower()
        aid = str(agency.get("id") or "").lower()
        city = str(agency.get("city") or "").lower()
        if lower in aliases or lower in name or lower == aid or lower == city:
            return agency
        if any(a and a in lower for a in aliases):
            return agency
    return None


def _normalize_phone(raw: str) -> str | None:
    digits = re.sub(r"\D", "", raw or "")
    if digits.startswith("241") and len(digits) >= 11:
        digits = digits[3:]
    if len(digits) == 8 and digits[:1] in "1234567":
        digits = "0" + digits
    if re.fullmatch(r"0[1-7]\d{6,7}", digits):
        return digits
    return None


def _extract_phone(text: str) -> str | None:
    for match in _PHONE.finditer(text or ""):
        phone = _normalize_phone(match.group(0))
        if phone:
            return phone
    return None


def format_meter(digits: str) -> str:
    cleaned = re.sub(r"\D", "", digits or "")
    if 9 <= len(cleaned) <= 13:
        return " ".join(cleaned[i : i + 3] for i in range(0, len(cleaned), 3))
    return digits


def _extract_matricule(text: str) -> str | None:
    for match in _MATRICULE.finditer(text or ""):
        raw = re.sub(r"[\s-]", "", match.group(0))
        if not is_matricule(raw):
            continue
        return raw.upper()
    return None


def _extract_meter(text: str) -> str | None:
    t = text or ""
    labeled = re.search(
        r"(?i)compteur\s*(?:n[o°º.]|num[ée]ro)?\s*[:=]?\s*(\d(?:[\s.\u00a0-]*\d){8,12})",
        t,
    )
    candidates = [labeled.group(1)] if labeled else []
    candidates.extend(m.group(0) for m in _METER_RUN.finditer(t))
    for raw in candidates:
        digits = re.sub(r"\D", "", raw)
        if re.fullmatch(r"0[1-7]\d{6,7}", digits):
            continue
        if 9 <= len(digits) <= 13:
            return digits
    return None


_NUMBER_WORDS = {
    "un": 1, "une": 1, "deux": 2, "trois": 3, "quatre": 4, "cinq": 5, "six": 6, "sept": 7, "huit": 8,
    "neuf": 9, "dix": 10, "onze": 11, "douze": 12, "treize": 13, "quatorze": 14, "quinze": 15, "seize": 16,
    "vingt": 20, "vingts": 20, "trente": 30, "quarante": 40, "cinquante": 50, "soixante": 60,
}


def _amount_in_words(text: str) -> int | None:
    """« deux mille cinq cents francs » → 2500 (transcription vocale en toutes lettres)."""
    words = re.findall(r"[a-zà-ÿ]+", _fold(text).replace("quatre-vingt", "quatrevingt"))
    best: int | None = None
    total = current = 0
    started = False
    for word in words + ["."]:
        if word in _NUMBER_WORDS:
            current += _NUMBER_WORDS[word]
            started = True
        elif word in {"quatrevingt", "quatrevingts"}:
            current += 80
            started = True
        elif word in {"cent", "cents"}:
            current = (current or 1) * 100
            started = True
        elif word == "mille":
            total += (current or 1) * 1000
            current = 0
            started = True
        elif word in {"million", "millions"}:
            total += (current or 1) * 1_000_000
            current = 0
            started = True
        elif word == "et" and started:
            continue
        else:
            value = total + current
            if started and 100 <= value <= 5_000_000:
                best = value
            total = current = 0
            started = False
    return best


def _extract_amount(text: str) -> int | None:
    stripped = _PHONE.sub(" ", text or "")
    stripped = _METER_RUN.sub(" ", stripped)
    best: int | None = None
    for match in _AMOUNT.finditer(stripped):
        raw = re.sub(r"\D", "", match.group(1))
        if not raw:
            continue
        value = int(raw)
        if value < 100 or value > 5_000_000:
            continue
        best = value
    return best if best is not None else _amount_in_words(stripped)


# Mots de la famille → alias du répertoire de démonstration.
_CONTACT_SYNONYMS = {
    "père": "papa",
    "pere": "papa",
    "dad": "papa",
    "parents": "papa",
    "parent": "papa",
    "mère": "maman",
    "mere": "maman",
    "mum": "maman",
    "mom": "maman",
}


def _fold(value: str) -> str:
    """Minuscules sans accents, pour comparer des prénoms dictés ou tapés."""
    import unicodedata

    decomposed = unicodedata.normalize("NFD", (value or "").lower())
    return "".join(c for c in decomposed if unicodedata.category(c) != "Mn")


def _contact_query(text: str, user_id: str | None = None) -> str | None:
    """Contact du répertoire nommé dans la phrase : alias, prénom ou synonyme familial."""
    t = _fold(text)
    for word, alias in _CONTACT_SYNONYMS.items():
        if re.search(rf"\b{_fold(word)}\b", t):
            return alias
    for row in accounts.list_beneficiaries(user_id):
        names = {str(row.get("alias") or ""), str(row.get("displayName") or "")}
        names |= {n.split()[0] for n in list(names) if n.split()}
        for name in names:
            if len(name) >= 3 and re.search(rf"\b{re.escape(_fold(name))}\b", t):
                return str(row.get("alias") or name)
    return None


def _contacts_hint(user_id: str | None) -> str:
    """« Papa, Maman, Obone… » : les noms du répertoire, pour les questions de précision."""
    names = [str(r.get("displayName") or r.get("alias") or "").split()[0] for r in accounts.list_beneficiaries(user_id)]
    names = [n for n in names if n]
    return ", ".join(names[:8]) if names else "Papa, Koumba"


def _agency_query(text: str) -> str | None:
    t = (text or "").lower()
    for agency in list_agencies():
        matricule = str(agency.get("matricule") or "")
        if matricule and matricule.lower() in t:
            return matricule
        for alias in agency.get("aliases") or []:
            if alias and str(alias).lower() in t:
                return str(alias)
        name = str(agency.get("name") or "")
        city = str(agency.get("city") or "")
        if city and city.lower() in t:
            return city
        if name and name.lower() in t:
            return name
    return None


def recent_matricules(user_id: str | None) -> list[dict[str, str]]:
    seen: list[dict[str, str]] = []
    known = {str(a.get("matricule") or "").upper(): a for a in list_agencies()}
    for tx in accounts.list_transactions(user_id, 20):
        kind = str(tx.get("type") or "")
        if kind != "WITHDRAWAL" and tx.get("category") != "retrait":
            continue
        code = str(tx.get("provider") or "").upper()
        if not is_matricule(code):
            continue
        if any(row["matricule"] == code for row in seen):
            continue
        agency = known.get(code)
        seen.append(
            {
                "matricule": code,
                "name": str((agency or {}).get("name") or tx.get("label") or code),
            }
        )
    return seen


def recent_meters(user_id: str | None) -> list[dict[str, str]]:
    seen: list[dict[str, str]] = []
    seen_refs: set[str] = set()
    for meter in accounts.list_meters(user_id):
        ref = re.sub(r"\D", "", str(meter.get("reference") or ""))
        if 9 <= len(ref) <= 13 and ref not in seen_refs:
            seen_refs.add(ref)
            seen.append(
                {
                    "reference": ref,
                    "provider": str(meter.get("provider") or "SEEG"),
                    "label": str(meter.get("label") or "Compteur"),
                }
            )
    for tx in accounts.list_transactions(user_id, 20):
        ref = re.sub(r"\D", "", str(tx.get("meterRef") or ""))
        if not (9 <= len(ref) <= 13) or ref in seen_refs:
            continue
        if str(tx.get("type") or "") != "BILL_PAYMENT" and tx.get("category") != "facture":
            continue
        seen_refs.add(ref)
        seen.append(
            {
                "reference": ref,
                "provider": str(tx.get("provider") or "SEEG"),
                "label": str(tx.get("label") or "Compteur récent"),
            }
        )
    return seen


def _matricule_choices(user_id: str | None) -> str:
    catalog = []
    for agency in list_agencies()[:4]:
        code = str(agency.get("matricule") or "")
        name = str(agency.get("name") or "")
        if code:
            catalog.append(f"{code} ({name})")
    recents = recent_matricules(user_id)
    recent_txt = ", ".join(f"{r['matricule']} ({r['name']})" for r in recents[:3])
    parts = []
    if catalog:
        parts.append(", ".join(catalog))
    if recent_txt:
        parts.append(f"récent : {recent_txt}")
    return " — ".join(parts) or "ex. M001, MXXXA"


def _pass_data_amount() -> int:
    for offer in sandbox_data.offer_catalog():
        if str(offer.get("id") or "") == "data-3go" and offer.get("priceAmount"):
            return int(offer["priceAmount"])
    return 3000


def _bill_provider(text: str) -> str | None:
    t = (text or "").lower()
    for key, label in _BILL_PROVIDERS.items():
        if key in t:
            return label
    return None


def _fmt(amount: int) -> str:
    return accounts.format_xaf(amount)


def _base_result(
    *,
    message: str,
    engine: str,
    language: str,
    pending: dict[str, Any] | None = None,
    escalate: bool = False,
    reason: str = "",
    quick: list[str] | None = None,
    cards: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    return {
        "message": message,
        "spoken": message,
        "pendingAction": pending,
        "escalate": escalate,
        "escalateReason": reason,
        "quickReplies": quick
        or (
            ["Mon solde", "Parler à un agent"]
            if language != "en"
            else ["My balance", "Talk to an agent"]
        ),
        "cards": cards or [],
        "engine": engine,
    }


def _need_login(language: str) -> dict[str, Any]:
    if language == "en":
        msg = (
            "Sign in with a demo account to simulate this Moov Money operation. "
            "Confirm only in the *555# menu — never share your PIN with Ayem."
        )
    else:
        msg = (
            "Connectez-vous avec un compte démo pour simuler cette opération Moov Money. "
            "La confirmation se fait uniquement dans le menu *555# — "
            "ne communiquez jamais votre PIN à Ayem."
        )
    return _base_result(message=msg, engine="money-login", language=language)


def _refuse_pin(language: str) -> dict[str, Any]:
    if language == "en":
        msg = (
            "I never collect a PIN in the conversation. "
            "If you want to confirm, use the *555# menu on screen."
        )
    else:
        msg = (
            "Je ne collecte jamais de code PIN dans la conversation. "
            "Pour valider, utilisez uniquement le menu *555# à l’écran."
        )
    return _base_result(message=msg, engine="money-pin-refuse", language=language)


def _propose(
    *,
    action: ActionType,
    amount: int,
    label: str,
    language: str,
    recipient: str | None = None,
    recipient_name: str | None = None,
    agency_id: str | None = None,
    agency_name: str | None = None,
    provider: str | None = None,
    reference: str | None = None,
    product: str | None = None,
) -> dict[str, Any]:
    pending = {
        "type": action,
        "amount": amount,
        "currency": "XAF",
        "label": label,
        "ussdMenu": "*555#",
    }
    if recipient:
        pending["recipient"] = recipient
    if recipient_name:
        pending["recipientName"] = recipient_name
    if agency_id:
        pending["agencyId"] = agency_id
    if agency_name:
        pending["agencyName"] = agency_name
    if provider:
        pending["provider"] = provider
    if reference:
        pending["reference"] = reference
    if product:
        pending["product"] = product

    dest = recipient_name or recipient or agency_name or provider or ""
    if language == "en":
        extra = f" to {dest}" if dest and action != "cash_out" else (f" at {dest}" if dest else "")
        if dest and dest in label:
            extra = ""
        if action == "bill" and reference:
            extra = f"{extra} (meter {format_meter(reference)})" if extra else f" (meter {format_meter(reference)})"
        msg = (
            f"I can simulate {label}: {_fmt(amount)}{extra}. "
            "Confirm in the *555# menu — I will never ask for your PIN aloud."
        )
        quick = ["Confirm *555#", "My balance", "Cancel"]
    else:
        extra = f" vers {dest}" if dest and action != "cash_out" else (f" — {dest}" if dest and action == "cash_out" else "")
        if dest and dest in label:
            # « Transfert vers Maman », « Retrait M0001 — Marchand M0001 » : le libellé nomme déjà la destination.
            extra = ""
        if action == "bill" and reference:
            extra = f"{extra} (compteur {format_meter(reference)})"
        msg = (
            f"Je peux simuler : {label} — {_fmt(amount)}{extra}. "
            "Confirmez dans le menu *555# — je ne demanderai jamais votre PIN à voix haute."
        )
        quick = ["Confirmer *555#", "Mon solde", "Annuler"]
    return _base_result(
        message=msg,
        engine="money-propose",
        language=language,
        pending=pending,
        quick=quick,
        cards=[
            {
                "type": "money",
                "id": action,
                "title": label,
                "text": dest or "*555#",
                "price": _fmt(amount),
                "color": "orange",
            }
        ],
    )


def _named_after_phone(text: str) -> str | None:
    """« au 06 22 33 44 (Paul) » : nom du contact choisi sur le téléphone, pour le libellé."""
    match = re.search(r"0[1-7](?:[\s.-]*\d){6,7}\s*\(([^()]{2,40})\)", text or "")
    name = (match.group(1).strip() if match else "") or None
    return name if name and not re.search(r"\d", name) else None


def _propose_topup(
    text: str,
    amount: int | None,
    dest: str,
    dest_name: str | None,
    summary: dict[str, Any],
    language: str,
) -> dict[str, Any]:
    """Recharge de crédit ou forfait data, pour soi ou pour un contact du répertoire."""
    data = bool(_PASS_DATA.search(text or ""))
    if data:
        amount = amount or _pass_data_amount()
    if not amount:
        return _base_result(
            message=(
                f"Quel montant de crédit recharger{f' pour {dest_name}' if dest_name else ''} ?"
                if language != "en"
                else "What airtime amount?"
            ),
            engine="money-clarify",
            language=language,
        )
    if int(summary["balance"]) < amount:
        what = "un forfait data" if data else "une recharge"
        return _base_result(
            message=(
                f"Solde insuffisant ({summary['balanceLabel']}) pour {what} de {_fmt(amount)}."
                if language != "en"
                else f"Insufficient balance ({summary['balanceLabel']}) for {_fmt(amount)}."
            ),
            engine="money-insufficient",
            language=language,
        )
    kind = "Forfait data" if data else "Recharge crédit"
    return _propose(
        action="airtime",
        amount=amount,
        label=f"{kind} pour {dest_name}" if dest_name else kind,
        language=language,
        recipient=dest,
        recipient_name=dest_name,
        product="pass-data" if data else "airtime",
    )


# « Ai-je assez pour envoyer… ? », « est-ce que mon solde suffit… ? » : la personne
# attend d'abord un oui ou un non, avant la proposition.
_ASKS_SUFFICIENCY = re.compile(
    r"(?i)\b(?:ai[\s-]*je|est[\s-]*ce\s+que\s+j['’]?\s*ai|j['’]?\s*ai|have\s+i(?:\s+got)?|do\s+i\s+have)\b"
    r"[^?.!]{0,40}?\b(?:assez|suffisamment|enough)\b"
    r"|\b(?:mon\s+solde|my\s+balance)\b[^?.!]{0,20}?\b(?:suffit|suffira|permet|est\s+suffisant|enough|cover)"
)


def asks_sufficiency(text: str) -> bool:
    return bool(_ASKS_SUFFICIENCY.search(text or ""))


def _answer_sufficiency(text: str, out: dict[str, Any], language: str) -> dict[str, Any]:
    """Oui ou non en tête de réponse quand la question porte sur le solde disponible."""
    if not asks_sufficiency(text):
        return out
    engine = out.get("engine")
    if engine == "money-propose":
        lead = "Yes, your balance covers it. " if language == "en" else "Oui, votre solde le permet. "
    elif engine == "money-insufficient":
        lead = "No. " if language == "en" else "Non. "
    else:
        return out
    message = str(out.get("message") or "")
    return {**out, "message": lead + message, "spoken": lead + str(out.get("spoken") or message)}


def handle_utterance(
    text: str,
    user_id: str | None,
    language: str = "fr",
) -> dict[str, Any]:
    """Identifie l’action et remplit les slots. Aucun mouvement."""
    return _answer_sufficiency(text, _handle_utterance(text, user_id, language), language)


def _handle_utterance(
    text: str,
    user_id: str | None,
    language: str = "fr",
) -> dict[str, Any]:
    if _SPOKEN_PIN.search(text or ""):
        return _refuse_pin(language)

    summary = accounts.account_summary(user_id)
    if not summary:
        return _need_login(language)

    if summary.get("pinStatus") == "locked":
        if language == "en":
            msg = (
                "Your simulated Moov Money PIN is locked. "
                "I cannot start an operation. An advisor can help."
            )
        else:
            msg = (
                "Votre code PIN Moov Money simulé est verrouillé. "
                "Je ne peux pas lancer d’opération. Un conseiller peut vous aider."
            )
        return _base_result(
            message=msg,
            engine="money-pin-locked",
            language=language,
            escalate=True,
            reason="PIN Moov Money verrouillé",
            quick=(
                ["Talk to an agent", "My balance"]
                if language == "en"
                else ["Parler à un agent", "Mon solde"]
            ),
        )

    t = text or ""
    amount = _extract_amount(t)
    phone = _extract_phone(t)
    contact_q = _contact_query(t, user_id)
    contact = resolve_contact(user_id, contact_q) if contact_q else None
    agency_q = _agency_query(t)
    agency = resolve_agency(agency_q or "") if agency_q else None
    matricule = _extract_matricule(t)
    if matricule:
        agency = resolve_agency(matricule) or agency
    meter = _extract_meter(t)
    self_phone = str(summary.get("phone") or "")
    reuse = bool(_REUSE.search(t))

    is_buy = bool(_PURCHASE.search(t) or _PASS_DATA.search(t) or _BILL.search(t) or looks_like_electric(t))
    # Crédit ou data pour un contact : une recharge sur son numéro, pas un envoi d'argent.
    is_topup = bool((_TOPUP.search(t) or _PASS_DATA.search(t)) and not _BILL.search(t) and not looks_like_electric(t))
    if is_topup and (contact or phone) and not _CASHOUT.search(t):
        return _propose_topup(t, amount, (contact or {}).get("phone") or phone or self_phone,
                              (contact or {}).get("displayName") or _named_after_phone(t), summary, language)
    is_send = bool(_TRANSFER.search(t) or phone or contact)
    # Envoi explicite (parents / contact / n°) prime sur un faux matricule.
    prefer_transfer = bool(is_send and (contact or phone) and not _CASHOUT.search(t))
    is_cash = (not prefer_transfer) and (
        looks_like_cash(t) or bool(agency) or bool(matricule)
    )

    if is_cash and not (is_send and not agency and not matricule):
        if not amount:
            return _base_result(
                message=(
                    "Quel montant souhaitez-vous retirer, et quel est le matricule "
                    f"de l’agence, du point agréé ou de l’agent Moov Money ({_matricule_choices(user_id)}) ?"
                    if language != "en"
                    else "What amount would you like to withdraw, and what is the agency/agent matricule (e.g. M001)?"
                ),
                engine="money-clarify",
                language=language,
            )
        if not agency and not matricule and reuse:
            recents = recent_matricules(user_id)
            if recents:
                matricule = recents[0]["matricule"]
                agency = resolve_agency(matricule)
        if not agency and not matricule:
            return _base_result(
                message=(
                    f"Pour un retrait de {_fmt(amount)}, indiquez le matricule "
                    f"(existant ou nouveau) : {_matricule_choices(user_id)}."
                    if language != "en"
                    else f"For a {_fmt(amount)} cash-out, give the agency or agent matricule (e.g. M001, MXXXA)."
                ),
                engine="money-clarify",
                language=language,
            )
        if matricule and not is_matricule(matricule):
            return _base_result(
                message=(
                    "Le matricule doit ressembler à M001 ou MXXXA. "
                    f"Historique ou catalogue : {_matricule_choices(user_id)}."
                    if language != "en"
                    else "The matricule looks like M001 or MXXXA. You can reuse a recent one or give a new code."
                ),
                engine="money-clarify",
                language=language,
            )
        code = (agency and str(agency.get("matricule") or matricule or "")) or matricule or ""
        code = code.upper()
        if not is_matricule(code):
            return _base_result(
                message=(
                    f"Indiquez un matricule valide pour le retrait de {_fmt(amount)} "
                    f"(ex. M001, MXXXA) : {_matricule_choices(user_id)}."
                    if language != "en"
                    else f"Give a valid matricule for the {_fmt(amount)} cash-out (e.g. M001)."
                ),
                engine="money-clarify",
                language=language,
            )
        if int(summary["balance"]) < amount:
            return _base_result(
                message=(
                    f"Solde insuffisant ({summary['balanceLabel']}) pour un retrait de {_fmt(amount)}."
                    if language != "en"
                    else f"Insufficient balance ({summary['balanceLabel']}) for a {_fmt(amount)} cash-out."
                ),
                engine="money-insufficient",
                language=language,
            )
        agency_name = str((agency or {}).get("name") or f"Marchand {code}")
        return _propose(
            action="cash_out",
            amount=amount,
            label=f"Retrait {code} — {agency_name}",
            language=language,
            agency_id=code,
            agency_name=agency_name,
        )

    if is_buy and not is_send:
        provider = _bill_provider(t)
        electric = looks_like_electric(t)
        if electric and not provider:
            provider = "SEEG"
        if _BILL.search(t) or provider or electric:
            if reuse and not meter:
                meters = recent_meters(user_id)
                if meters:
                    meter = meters[0]["reference"]
                    provider = provider or meters[0].get("provider") or "SEEG"
            if not amount:
                return _base_result(
                    message=(
                        "Quel montant de facture faut-il régler, et quel est le numéro de compteur "
                        "(ex. 123 456 789 890) ? Vous pouvez aussi réutiliser un compteur récent."
                        if language != "en"
                        else "What bill amount, and which meter number? You can also reuse a recent meter."
                    ),
                    engine="money-clarify",
                    language=language,
                )
            if not provider:
                return _base_result(
                    message=(
                        "Précisez le facturier : SEEG, Canal+, Startimes, Gabon Telecom ou Trésor Public."
                        if language != "en"
                        else "Which biller: SEEG, Canal+, Startimes, Gabon Telecom or Trésor Public?"
                    ),
                    engine="money-clarify",
                    language=language,
                )
            if electric or provider == "SEEG":
                if not meter:
                    meters = recent_meters(user_id)
                    recent_txt = ", ".join(
                        f"{format_meter(m['reference'])} ({m.get('label') or m['provider']})"
                        for m in meters[:2]
                    )
                    extra = f" Compteurs récents : {recent_txt}." if recent_txt else ""
                    return _base_result(
                        message=(
                            f"Pour {_fmt(amount)} d’électricité ({provider}), indiquez le numéro de compteur "
                            f"(ex. 123 456 789 890) ou dites « utilise le compteur récent ».{extra}"
                            if language != "en"
                            else f"For {_fmt(amount)} electricity, give the meter number or say “use the recent meter”."
                        ),
                        engine="money-clarify",
                        language=language,
                    )
            if int(summary["balance"]) < amount:
                return _base_result(
                    message=(
                        f"Solde insuffisant ({summary['balanceLabel']}) pour {_fmt(amount)}."
                        if language != "en"
                        else f"Insufficient balance ({summary['balanceLabel']}) for {_fmt(amount)}."
                    ),
                    engine="money-insufficient",
                    language=language,
                )
            reference = meter or f"DEMO-{provider[:4].upper()}-{amount}"
            label = (
                f"Électricité {provider} — compteur {format_meter(meter)}"
                if meter and (electric or provider == "SEEG")
                else f"Facture {provider}"
            )
            return _propose(
                action="bill",
                amount=amount,
                label=label,
                language=language,
                provider=provider,
                reference=reference,
            )

        return _propose_topup(t, amount, phone or self_phone, None, summary, language)

    # Transfert (défaut money)
    dest_phone = (contact or {}).get("phone") if contact else phone
    dest_name = (contact or {}).get("displayName") if contact else _named_after_phone(t)
    if contact_q and not contact:
        return _base_result(
            message=(
                "Je ne trouve pas ce contact dans le répertoire démo. "
                f"Essayez {_contacts_hint(user_id)}, ou un numéro à 8 chiffres."
                if language != "en"
                else "That name is not in the demo directory. Try Papa, Koumba, or an 8-digit number."
            ),
            engine="money-unknown-contact",
            language=language,
        )
    if not amount:
        if dest_phone and dest_name:
            msg = (
                f"Quel montant envoyer à {dest_name} ?"
                if language != "en"
                else f"What amount should I send to {dest_name}?"
            )
        else:
            msg = (
                f"Quel montant envoyer, et à qui ({_contacts_hint(user_id)}, ou un numéro) ?"
                if language != "en"
                else "What amount should I send, and to whom (Papa, Koumba, or a number)?"
            )
        return _base_result(
            message=msg,
            engine="money-clarify",
            language=language,
        )
    if not dest_phone:
        return _base_result(
            message=(
                f"Pour envoyer {_fmt(amount)}, indiquez un contact du répertoire "
                f"({_contacts_hint(user_id)}) ou un numéro gabonais."
                if language != "en"
                else f"To send {_fmt(amount)}, name a directory contact (Papa, Koumba) or a Gabonese number."
            ),
            engine="money-clarify",
            language=language,
        )
    if int(summary["balance"]) < amount:
        return _base_result(
            message=(
                f"Solde insuffisant ({summary['balanceLabel']}) pour un envoi de {_fmt(amount)}."
                if language != "en"
                else f"Insufficient balance ({summary['balanceLabel']}) to send {_fmt(amount)}."
            ),
            engine="money-insufficient",
            language=language,
        )
    return _propose(
        action="transfer",
        amount=amount,
        label=f"Transfert vers {dest_name or dest_phone}",
        language=language,
        recipient=dest_phone,
        recipient_name=dest_name,
    )


def propose_from_live(text: str, user_id: str | None, language: str = "fr") -> dict[str, Any] | None:
    """Pour le canal Live : None si ce n’est pas une demande d’opération."""
    from app.nlu import classify_request

    if classify_request(text or "").kind != "transaction":
        return None
    if not classify_money(text or ""):
        return None
    out = handle_utterance(text, user_id, language=language)
    pending = out.get("pendingAction")
    if not pending:
        return {
            "type": "pending_action",
            "pendingAction": None,
            "message": frame_reply(out.get("message") or "", "fang" if language == "fang" else language)
            if language in {"fang", "punu", "bakota", "myene"}
            else out.get("message"),
            "escalate": bool(out.get("escalate")),
            "escalateReason": out.get("escalateReason") or "",
        }
    return {"type": "pending_action", "pendingAction": pending, "message": out.get("message")}
