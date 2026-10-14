"""Comptes Moov Money simulés (POC) — solde, transactions, PIN/PUK, offres.

Les chiffres proviennent de `data/sandbox/accounts.json`, partagé avec le socle
Next.js : l'assistant et les écrans annoncent ainsi toujours le même solde.
Aucune donnée réelle ; PIN et PUK ne sont jamais exposés en clair, et le PUK
déclenche une escalade conseiller (CDC).
"""

from __future__ import annotations

import re
from functools import lru_cache
from statistics import mean
from typing import Any

from app import sandbox_data

_FALLBACK_OFFERS = [
    {"id": "gab-bgfi", "title": "Retrait GAB BGFIBank sans carte", "text": "*555#, 8 Ma Banque", "price": "3 % de frais", "color": "orange"},
    {"id": "data-3go", "title": "Pass Data 3 Go", "text": "*555*4#", "price": "3 000 XAF", "color": "blue"},
]


def _transaction(raw: dict[str, Any]) -> dict[str, Any]:
    # Le socle stocke un montant positif et un sens ; l'assistant raisonne sur
    # un montant signé, plus lisible dans un fil de conversation.
    amount = int(raw["amount"])
    return {
        "id": raw["reference"],
        "label": raw["label"],
        "amount": -amount if raw["direction"] == "DEBIT" else amount,
        "createdAt": sandbox_data.hours_ago(raw["ageHours"]).isoformat(),
        "category": raw.get("category", ""),
        "type": raw.get("type", ""),
        "provider": raw.get("provider", ""),
        "meterRef": raw.get("meterRef", ""),
    }


def _offers_for(wallet: dict[str, Any]) -> list[dict[str, Any]]:
    """Même règle de sélection que le module Offres : segment du client, et
    offres d'assistance quand le compte est en difficulté."""
    segment = wallet.get("segment", "standard")
    pin_locked = wallet.get("pinStatus") == "locked"
    puk_locked = bool(wallet.get("pukLocked"))
    selected = []
    for offer in sandbox_data.offer_catalog():
        condition = offer.get("condition")
        if condition == "pinLocked" and not pin_locked:
            continue
        if condition == "pukLocked" and not puk_locked:
            continue
        segments = offer.get("segments") or []
        if not condition and segments and segment not in segments:
            continue
        selected.append(
            {
                "id": offer["id"],
                "title": offer["title"],
                "text": offer["description"],
                "price": offer["price"],
                "color": offer.get("color", "orange"),
                "recommended": bool(condition),
            }
        )
    selected.sort(key=lambda offer: not offer["recommended"])
    return selected


@lru_cache(maxsize=1)
def _accounts() -> dict[str, dict[str, Any]]:
    built: dict[str, dict[str, Any]] = {}
    for seed in sandbox_data.accounts():
        wallet = seed["wallet"]
        built[seed["id"]] = {
            "displayName": seed["displayName"],
            "phone": seed["phone"],
            "balance": wallet["balance"],
            "currency": sandbox_data.currency(),
            "pinStatus": wallet["pinStatus"],
            "pinAttemptsLeft": wallet["pinAttemptsLeft"],
            "simStatus": wallet["simStatus"],
            "pukLocked": wallet["pukLocked"],
            "avgMonthlySpend": wallet["avgMonthlySpend"],
            "txPerWeek": wallet["txPerWeek"],
            "segment": wallet["segment"],
            "preferredLanguage": seed.get("locale", "fr"),
            "beneficiaries": list(seed.get("beneficiaries") or []),
            "meters": list(seed.get("meters") or []),
            "tickets": list(seed.get("tickets") or []),
            "transactions": [_transaction(tx) for tx in seed["transactions"]],
            "offers": _offers_for(wallet),
        }
    return built


def __getattr__(name: str):
    # `ACCOUNTS` reste accessible pour les appelants historiques, mais reste
    # construit à la demande depuis le jeu de données partagé.
    if name == "ACCOUNTS":
        return _accounts()
    raise AttributeError(name)


def resolve_account_id(user_id: str | None) -> str | None:
    """Compte démo désigné par son identifiant exact ou par son numéro normalisé.

    Égalité stricte : un suffixe ne suffit plus (« 9906123456 » ou un identifiant
    qui finirait par un numéro ne donnent accès à aucun portefeuille).
    """
    from app.users import normalize_phone

    if not user_id:
        return None
    raw = str(user_id).strip()
    accounts = _accounts()
    if raw in accounts:
        return raw
    phone = normalize_phone(raw)
    if not phone or not re.fullmatch(r"\+?[\d\s.-]+", raw):
        return None
    for aid, acc in accounts.items():
        if acc["phone"] == phone:
            return aid
    return None


def get_account(user_id: str | None) -> dict[str, Any] | None:
    aid = resolve_account_id(user_id)
    return _accounts().get(aid) if aid else None


def format_xaf(amount: int) -> str:
    return f"{amount:,}".replace(",", " ") + " FCFA"


def account_summary(user_id: str | None) -> dict[str, Any] | None:
    acc = get_account(user_id)
    if not acc:
        return None
    txs = acc["transactions"]
    outflows = [abs(t["amount"]) for t in txs if t["amount"] < 0]
    inflows = [t["amount"] for t in txs if t["amount"] > 0]
    return {
        "userId": resolve_account_id(user_id),
        "displayName": acc["displayName"],
        "phone": acc["phone"],
        "balance": acc["balance"],
        "currency": acc["currency"],
        "balanceLabel": format_xaf(acc["balance"]),
        "pinStatus": acc["pinStatus"],
        "pinAttemptsLeft": acc["pinAttemptsLeft"],
        "simStatus": acc["simStatus"],
        "pukLocked": acc["pukLocked"],
        "avgMonthlySpend": acc["avgMonthlySpend"],
        "avgMonthlySpendLabel": format_xaf(acc["avgMonthlySpend"]),
        "txPerWeek": acc["txPerWeek"],
        "avgOutflow": int(mean(outflows)) if outflows else 0,
        "avgInflow": int(mean(inflows)) if inflows else 0,
        "transactionCount": len(txs),
        "segment": acc["segment"],
        "preferredLanguage": acc["preferredLanguage"],
        "mock": True,
        "updatedAt": sandbox_data.hours_ago(0).isoformat(),
    }


def list_transactions(user_id: str | None, limit: int = 10) -> list[dict[str, Any]]:
    acc = get_account(user_id)
    if not acc:
        return []
    return list(acc["transactions"][:limit])


def list_offers(user_id: str | None) -> list[dict[str, Any]]:
    acc = get_account(user_id)
    if not acc:
        return list(_FALLBACK_OFFERS)
    return list(acc["offers"])


def list_beneficiaries(user_id: str | None) -> list[dict[str, Any]]:
    acc = get_account(user_id)
    if not acc:
        return []
    return list(acc.get("beneficiaries") or [])


def list_meters(user_id: str | None) -> list[dict[str, Any]]:
    acc = get_account(user_id)
    if not acc:
        return []
    return list(acc.get("meters") or [])


def list_tickets(user_id: str | None) -> list[dict[str, Any]]:
    acc = get_account(user_id)
    if not acc:
        return []
    out: list[dict[str, Any]] = []
    for raw in acc.get("tickets") or []:
        events = list(raw.get("events") or [])
        last = events[-1] if events else {}
        age = last.get("ageHours", raw.get("ageHours", 0))
        out.append(
            {
                "reference": str(raw.get("reference") or ""),
                "category": str(raw.get("category") or ""),
                "description": str(raw.get("description") or ""),
                "summary": str(raw.get("summary") or ""),
                "status": str(raw.get("status") or "OPEN"),
                "updatedAt": sandbox_data.hours_ago(float(age or 0)).isoformat(),
                "lastNote": str(last.get("note") or ""),
            }
        )
    return out


def knowledge_block(user_id: str | None) -> str:
    s = account_summary(user_id)
    if not s:
        return (
            "Aucun compte Moov Money simulé lié. "
            "Uniquement si le client demande son solde, ses opérations ou une action sur son "
            "compte : invitez-le à se connecter avec un compte démo POC. "
            "Pour une question d’information (frais, procédure, documents), n’en parlez pas."
        )
    txs = list_transactions(user_id, 5)
    lines = [
        # Minimisation (RGPD) : le modèle n'a pas besoin du numéro du client.
        f"Client : {s['displayName']}",
        f"Solde Moov Money : {s['balanceLabel']} (simulation POC)",
        f"Dépenses moyennes mensuelles : {s['avgMonthlySpendLabel']}",
        f"Fréquence : ~{s['txPerWeek']} transactions / semaine",
        f"Statut PIN : {s['pinStatus']} (tentatives restantes : {s['pinAttemptsLeft']})",
        f"SIM : {s['simStatus']}",
        "PUK : jamais communiqué par l’assistant — escalade conseiller obligatoire.",
        "Dernières opérations :",
    ]
    for t in txs:
        sign = "+" if t["amount"] > 0 else ""
        lines.append(f"- {t['createdAt'][:10]} · {t['label']} · {sign}{format_xaf(t['amount'])}")
    return "\n".join(lines)
