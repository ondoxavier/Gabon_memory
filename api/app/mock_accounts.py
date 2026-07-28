"""Comptes Moov Money simulés (POC) — solde, transactions, PIN/PUK, offres.

Aucune donnée réelle : PIN/PUK ne sont jamais exposés en clair.
Le PUK déclenche une escalade conseiller (CDC).
"""

from __future__ import annotations

from datetime import datetime, timezone
from statistics import mean
from typing import Any

ACCOUNTS: dict[str, dict[str, Any]] = {
    "user-jean-direl": {
        "displayName": "Jean Direl",
        "phone": "06123456",
        "balance": 1_248_500,
        "currency": "XAF",
        "pinStatus": "ok",
        "pinAttemptsLeft": 3,
        "simStatus": "active",
        "pukLocked": False,
        "avgMonthlySpend": 185_000,
        "txPerWeek": 4.2,
        "segment": "premium",
        "preferredLanguage": "fr",
        "transactions": [
            {"id": "TX-7842", "label": "Supermarché Mbolo", "amount": -28_500, "createdAt": "2026-07-17T11:42:00Z", "category": "achat"},
            {"id": "TX-7794", "label": "Alain N.", "amount": 75_000, "createdAt": "2026-07-16T18:10:00Z", "category": "reçu"},
            {"id": "TX-7701", "label": "Canal+", "amount": -15_000, "createdAt": "2026-07-14T09:00:00Z", "category": "facture"},
            {"id": "TX-7610", "label": "Recharge *555#", "amount": -5_000, "createdAt": "2026-07-12T20:15:00Z", "category": "airtime"},
            {"id": "TX-7522", "label": "Marché Mont-Bouët", "amount": -12_800, "createdAt": "2026-07-10T13:30:00Z", "category": "achat"},
            {"id": "TX-7400", "label": "Salaire", "amount": 450_000, "createdAt": "2026-07-01T08:00:00Z", "category": "reçu"},
        ],
        "offers": [
            {"id": "hl-5h", "title": "Heures Liberté 5 h", "text": "5 000 FCFA · appels illimités le week-end", "price": "5 000 XAF", "color": "orange"},
            {"id": "data-3go", "title": "Pass Data 3 Go", "text": "Valable 7 jours · *555*4#", "price": "3 000 XAF", "color": "blue"},
            {"id": "mm-cashback", "title": "Cashback Moov Money", "text": "2 % sur vos paiements marchands cette semaine", "price": "Offert", "color": "teal"},
        ],
    },
    "user-christian-beyeme": {
        "displayName": "Christian BEYEME",
        "phone": "06123457",
        "balance": 382_750,
        "currency": "XAF",
        "pinStatus": "locked",
        "pinAttemptsLeft": 0,
        "simStatus": "active",
        "pukLocked": False,
        "avgMonthlySpend": 96_000,
        "txPerWeek": 2.8,
        "segment": "standard",
        "preferredLanguage": "fr",
        "transactions": [
            {"id": "TX-8811", "label": "Uber Eats", "amount": -8_200, "createdAt": "2026-07-20T19:40:00Z", "category": "achat"},
            {"id": "TX-8790", "label": "Marie O.", "amount": -25_000, "createdAt": "2026-07-19T12:05:00Z", "category": "envoi"},
            {"id": "TX-8702", "label": "SEEG", "amount": -18_400, "createdAt": "2026-07-15T10:00:00Z", "category": "facture"},
            {"id": "TX-8601", "label": "Dépôt agent", "amount": 100_000, "createdAt": "2026-07-08T16:20:00Z", "category": "reçu"},
        ],
        "offers": [
            {"id": "unlock-assist", "title": "Déblocage PIN", "text": "Votre PIN est verrouillé — un conseiller peut vous guider", "price": "Assistance", "color": "orange"},
            {"id": "data-1go", "title": "Pass Data 1 Go", "text": "Valable 24 h · *555*4#", "price": "1 000 XAF", "color": "blue"},
        ],
    },
    "user-xavier-ondo": {
        "displayName": "Xavier Ondo",
        "phone": "06123458",
        "balance": 56_200,
        "currency": "XAF",
        "pinStatus": "ok",
        "pinAttemptsLeft": 2,
        "simStatus": "puk_required",
        "pukLocked": True,
        "avgMonthlySpend": 42_000,
        "txPerWeek": 1.5,
        "segment": "mass",
        "preferredLanguage": "fr",
        "transactions": [
            {"id": "TX-9102", "label": "Boutique Owendo", "amount": -3_500, "createdAt": "2026-07-21T08:15:00Z", "category": "achat"},
            {"id": "TX-9055", "label": "Transfert reçu", "amount": 20_000, "createdAt": "2026-07-18T14:00:00Z", "category": "reçu"},
            {"id": "TX-9001", "label": "Airtime", "amount": -2_000, "createdAt": "2026-07-11T21:00:00Z", "category": "airtime"},
        ],
        "offers": [
            {"id": "sim-help", "title": "Assistance SIM / PUK", "text": "Pour le PUK, un agent Moov doit vérifier votre identité", "price": "Conseiller", "color": "orange"},
            {"id": "hl-1h", "title": "Heures Liberté 1 h", "text": "1 000 FCFA · idéal pour rester joignable", "price": "1 000 XAF", "color": "blue"},
        ],
    },
}


def resolve_account_id(user_id: str | None) -> str | None:
    if not user_id:
        return None
    if user_id in ACCOUNTS:
        return user_id
    for aid, acc in ACCOUNTS.items():
        if acc["phone"] == user_id or str(user_id).endswith(acc["phone"]):
            return aid
    return None


def get_account(user_id: str | None) -> dict[str, Any] | None:
    aid = resolve_account_id(user_id)
    return ACCOUNTS.get(aid) if aid else None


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
        "updatedAt": datetime.now(timezone.utc).isoformat(),
    }


def list_transactions(user_id: str | None, limit: int = 10) -> list[dict[str, Any]]:
    acc = get_account(user_id)
    if not acc:
        return []
    return list(acc["transactions"][:limit])


def list_offers(user_id: str | None) -> list[dict[str, Any]]:
    acc = get_account(user_id)
    if not acc:
        return [
            {"id": "hl-5h", "title": "Heures Liberté 5 h", "text": "5 000 FCFA", "price": "5 000 XAF", "color": "orange"},
            {"id": "data-3go", "title": "Pass Data 3 Go", "text": "*555*4#", "price": "3 000 XAF", "color": "blue"},
        ]
    return list(acc["offers"])


def knowledge_block(user_id: str | None) -> str:
    s = account_summary(user_id)
    if not s:
        return (
            "Aucun compte Moov Money simulé lié. "
            "Invitez l’utilisateur à se connecter avec un compte démo POC."
        )
    txs = list_transactions(user_id, 5)
    lines = [
        f"Client : {s['displayName']} ({s['phone']})",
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
