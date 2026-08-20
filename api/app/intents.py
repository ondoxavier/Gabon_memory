"""Intents compte / escalade / offres — réponses structurées pour le chat UI."""

from __future__ import annotations

import re
from typing import Any

from app import mock_accounts as accounts

_ESC = re.compile(
    r"(?i)\b(agent|conseiller|humain|opérateur|operateur|parler (à|a) quelqu|escalade|plainte|réclamation|reclamation)\b",
)
_BAL = re.compile(r"(?i)\b(solde|balance|combien (j.?ai|il me reste)|argent (sur|disponible)|available)\b")
_TX = re.compile(
    r"(?i)\b(transaction|opérations?|operations?|historique (des )?paiements?|mes (achats|envois)|périodicité|periodicite|en moyenne|moyenne|fréquence|frequence)\b",
)
_PIN = re.compile(r"(?i)\b(pin|code secret|code moov money|mot de passe moov)\b")
_PUK = re.compile(r"(?i)\b(puk|sim (bloqu|lock)|code puk|débloquer (la )?sim|debloquer (la )?sim)\b")
_OFFER = re.compile(
    r"(?i)\b(offre|forfaits?|pass data|pass internet|heures? liberté|heures? liberte|"
    r"promo|promotion|internet|data|connexion|go\b|méga|mega)\b",
)
_TRANSFER = re.compile(
    r"(?i)\b(envoyer|transfert|transférer|transferer|envoi d.?argent|"
    r"argent (à|a) (mes )?parents|envoyer de l.?argent)\b",
)


def classify(message: str) -> str | None:
    t = message or ""
    if _ESC.search(t):
        return "escalate"
    if _PUK.search(t):
        return "puk"
    if _PIN.search(t):
        return "pin"
    if _BAL.search(t):
        return "balance"
    if _TX.search(t):
        return "transactions"
    if _TRANSFER.search(t):
        return "transfer_guide"
    if _OFFER.search(t):
        return "offers"
    return None


def _quick_fr(*items: str) -> list[str]:
    return list(items)


def handle_intent(intent: str, user_id: str | None, language: str = "fr") -> dict[str, Any]:
    en = language == "en"
    fang = language == "fang"
    summary = accounts.account_summary(user_id)
    cards: list[dict[str, Any]] = []
    escalate = False
    escalate_reason = ""

    if intent == "escalate":
        escalate = True
        escalate_reason = "Demande explicite d’un conseiller"
        if fang:
            msg = (
                "Ma yem. Nge o nsua conseiller, o kobo « Parler à un agent » ai écran, "
                "to o kobo 222."
            )
        elif en:
            msg = "I can connect you with a Moov Africa advisor. Tap “Talk to an agent” or dial 222."
        else:
            msg = "Je peux vous orienter vers un conseiller Moov Africa. Touchez « Parler à un agent » ou composez le 222."
        return {
            "message": msg,
            "spoken": msg,
            "escalate": True,
            "escalateReason": escalate_reason,
            "quickReplies": (
                ["Kobo 222", "Solde", "Offres"]
                if fang
                else _quick_fr("Parler à un agent", "Mon solde", "Voir mes offres")
                if not en
                else ["Talk to an agent", "My balance", "See offers"]
            ),
            "cards": [],
            "engine": "account-escalate",
        }

    if intent == "puk":
        escalate = True
        escalate_reason = "Demande PUK / SIM — sécurité"
        name = summary["displayName"] if summary else ("Customer" if en else "Client")
        if fang:
            msg = (
                f"{name}, Ayem se kobo code PUK. Conseiller e ne o yen identité. "
                "O kobo « Parler à un agent » to 222."
            )
        elif en:
            msg = (
                f"{name}, for security Moov Assist never shares a PUK code. "
                "An agent must verify your identity. Tap “Talk to an agent” or dial 222."
            )
        else:
            msg = (
                f"{name}, pour votre sécurité Moov Assist ne communique jamais un code PUK. "
                "Un conseiller doit vérifier votre identité. Touchez « Parler à un agent » ou le 222."
            )
        return {
            "message": msg,
            "spoken": msg,
            "escalate": True,
            "escalateReason": escalate_reason,
            "quickReplies": (
                ["Kobo 222", "Solde"]
                if fang
                else ["Parler à un agent", "Statut de ma SIM", "Aide PIN"]
                if not en
                else ["Talk to an agent", "SIM status", "PIN help"]
            ),
            "cards": [
                {
                    "type": "security",
                    "title": "PUK & SIM" if en else "PUK & SIM",
                    "text": "Identity check required · 222" if en else "Vérification d’identité requise · 222",
                    "color": "orange",
                }
            ],
            "engine": "account-puk",
        }

    if intent == "pin":
        if not summary:
            if fang:
                msg = "O so compte démo nge o nsua yen PIN simulé."
            elif en:
                msg = "Sign in with a demo account to see your simulated PIN status."
            else:
                msg = "Connectez-vous avec un compte démo pour voir le statut PIN simulé."
            return {
                "message": msg,
                "spoken": msg,
                "escalate": False,
                "quickReplies": ["Mon solde", "Parler à un agent"],
                "cards": [],
                "engine": "account-pin",
            }
        locked = summary["pinStatus"] == "locked"
        if locked:
            escalate = True
            escalate_reason = "PIN Moov Money verrouillé"
            if fang:
                msg = (
                    f"PIN Moov Money e ne verrouillé (simulation). "
                    f"Tentatives : {summary['pinAttemptsLeft']}. O kobo agent — ma se nsua PIN."
                )
            elif en:
                msg = (
                    f"Your Moov Money PIN appears locked (simulation). "
                    f"Attempts left: {summary['pinAttemptsLeft']}. An agent can guide the unlock — we never ask for your PIN here."
                )
            else:
                msg = (
                    f"Votre code PIN Moov Money semble verrouillé (simulation). "
                    f"Tentatives restantes : {summary['pinAttemptsLeft']}. "
                    "Un conseiller peut vous guider — nous ne demandons jamais votre PIN ici."
                )
        else:
            if fang:
                msg = (
                    f"PIN : OK · {summary['pinAttemptsLeft']} tentative(s) (simulation). "
                    "O se kobo PIN ai chat."
                )
            elif en:
                msg = (
                    f"PIN status: OK · {summary['pinAttemptsLeft']} attempts left (simulation). "
                    "Never share your PIN in chat. If locked, ask for an agent."
                )
            else:
                msg = (
                    f"Statut PIN : OK · {summary['pinAttemptsLeft']} tentative(s) restante(s) (simulation). "
                    "Ne communiquez jamais votre PIN dans le chat. S’il est bloqué, demandez un agent."
                )
        cards.append(
            {
                "type": "security",
                "title": "PIN Moov Money",
                "text": f"Status: {summary['pinStatus']} · left: {summary['pinAttemptsLeft']}",
                "color": "orange" if locked else "teal",
            }
        )
        return {
            "message": msg,
            "spoken": msg,
            "escalate": escalate,
            "escalateReason": escalate_reason,
            "quickReplies": (
                ["Kobo 222", "Solde"]
                if fang
                else ["Parler à un agent", "Mon solde", "PUK / SIM"]
                if not en
                else ["Talk to an agent", "My balance", "PUK / SIM"]
            ),
            "cards": cards,
            "engine": "account-pin",
        }

    if intent == "balance":
        if not summary:
            if fang:
                msg = "O so compte démo nge o nsua yen solde."
            elif en:
                msg = "No simulated wallet linked. Use a demo login first."
            else:
                msg = "Aucun portefeuille simulé lié. Connectez-vous d’abord avec un compte démo."
            return {"message": msg, "spoken": msg, "escalate": False, "quickReplies": [], "cards": [], "engine": "account-balance"}
        if fang:
            msg = (
                f"Mbolo we. {summary['displayName']}, solde Moov Money e ne {summary['balanceLabel']} "
                f"(simulation POC). Dépenses : {summary['avgMonthlySpendLabel']} · "
                f"{summary['txPerWeek']} opérations / semaine."
            )
        elif en:
            msg = (
                f"{summary['displayName']}, your Moov Money balance is {summary['balanceLabel']} "
                f"(POC simulation). Average monthly spend: {summary['avgMonthlySpendLabel']} · "
                f"about {summary['txPerWeek']} transactions per week."
            )
        else:
            msg = (
                f"{summary['displayName']}, votre solde Moov Money est de {summary['balanceLabel']} "
                f"(simulation POC). Dépenses moyennes : {summary['avgMonthlySpendLabel']} · "
                f"environ {summary['txPerWeek']} opérations par semaine."
            )
        cards.append(
            {
                "type": "balance",
                "title": "Solde Moov Money" if not en else "Moov Money balance",
                "text": summary["balanceLabel"],
                "meta": f"Moy. {summary['avgMonthlySpendLabel']}/mois · {summary['txPerWeek']}/sem.",
                "color": "orange",
            }
        )
        return {
            "message": msg,
            "spoken": msg,
            "escalate": False,
            "quickReplies": (
                ["Moov Money *555#", "Offres", "Kobo 222"]
                if fang
                else ["Mes transactions", "Voir mes offres", "Parler à un agent"]
                if not en
                else ["My transactions", "See offers", "Talk to an agent"]
            ),
            "cards": cards,
            "engine": "account-balance",
        }

    if intent == "transactions":
        if not summary:
            msg = (
                "O so compte nge o nsua yen historique."
                if fang
                else "Connectez-vous pour voir l’historique simulé."
                if not en
                else "Sign in to see simulated history."
            )
            return {"message": msg, "spoken": msg, "escalate": False, "quickReplies": [], "cards": [], "engine": "account-tx"}
        txs = accounts.list_transactions(user_id, 5)
        lines = []
        for t in txs:
            sign = "+" if t["amount"] > 0 else ""
            lines.append(f"• {t['createdAt'][:10]} — {t['label']} : {sign}{accounts.format_xaf(t['amount'])}")
            cards.append(
                {
                    "type": "transaction",
                    "title": t["label"],
                    "text": f"{sign}{accounts.format_xaf(t['amount'])}",
                    "meta": t["createdAt"][:10],
                    "color": "blue" if t["amount"] > 0 else "orange",
                }
            )
        if fang:
            msg = (
                f"Opérations récentes (simulation). Sortie ≈ {accounts.format_xaf(summary['avgOutflow'])}. "
                f"Rythme ≈ {summary['txPerWeek']}/semaine.\n" + "\n".join(lines)
            )
        elif en:
            msg = (
                f"Here is your recent activity (simulation). Average outflow ≈ {accounts.format_xaf(summary['avgOutflow'])}. "
                f"Cadence ≈ {summary['txPerWeek']}/week.\n" + "\n".join(lines)
            )
        else:
            msg = (
                f"Voici vos opérations récentes (simulation). Sortie moyenne ≈ {accounts.format_xaf(summary['avgOutflow'])}. "
                f"Rythme ≈ {summary['txPerWeek']}/semaine.\n" + "\n".join(lines)
            )
        return {
            "message": msg,
            "spoken": msg.split("\n")[0],
            "escalate": False,
            "quickReplies": (
                ["Solde", "Offres", "Kobo 222"]
                if fang
                else ["Mon solde", "Voir mes offres", "Parler à un agent"]
                if not en
                else ["My balance", "See offers", "Talk to an agent"]
            ),
            "cards": cards,
            "engine": "account-tx",
        }

    if intent == "offers":
        offers = accounts.list_offers(user_id)
        for o in offers:
            cards.append(
                {
                    "type": "offer",
                    "id": o["id"],
                    "title": o["title"],
                    "text": o["text"],
                    "price": o.get("price", ""),
                    "color": o.get("color", "orange"),
                }
            )
        if fang:
            msg = (
                "Mbolo. Pass Data / forfait : o kobo *555*4# to Moov Money, "
                "to *222# (voix+data). Cards ci-dessous."
            )
        elif en:
            msg = (
                "Here are personalized offers. To activate a Data Pass, dial *555*4# "
                "or open the Moov Money app. Voice+data plans: *222#."
            )
        else:
            msg = (
                "Voici des offres adaptées. Pour un Pass Data : composez *555*4# "
                "ou ouvrez l’application Moov Money. Forfaits voix+data : *222#. "
                "Ne communiquez jamais votre PIN."
            )
        return {
            "message": msg,
            "spoken": msg,
            "escalate": False,
            "quickReplies": (
                ["Pass Data *555*4#", "Solde", "Kobo 222"]
                if fang
                else ["Pass Data *555*4#", "Heures Liberté", "Mon solde"]
                if not en
                else ["Data pass *555*4#", "Call plans", "My balance"]
            ),
            "cards": cards,
            "engine": "account-offers",
        }

    if intent == "transfer_guide":
        if fang:
            msg = (
                "Envoi d’argent : o kobo *555# to application Moov Money "
                "(menu Transfert). O se kobo PIN ai Ayem — confirmation sur le téléphone. "
                "Écran Paiements (démo) ai Moov Assist."
            )
        elif en:
            msg = (
                "To send money to family: dial *555# or use the Moov Money app (Transfer). "
                "Never share your PIN with Ayem — confirm only on your phone. "
                "The Payments screen in Moov Assist is a demo sandbox."
            )
        else:
            msg = (
                "Pour envoyer de l’argent à vos parents : composez *555# ou ouvrez "
                "l’application Moov Money (Transfert). Ne communiquez jamais votre PIN "
                "à Ayem — la confirmation se fait uniquement sur votre téléphone. "
                "L’écran Paiements de Moov Assist propose une simulation (démo)."
            )
        return {
            "message": msg,
            "spoken": msg,
            "escalate": False,
            "quickReplies": (
                ["Moov Money *555#", "Solde", "Kobo 222"]
                if fang
                else ["Moov Money *555#", "Mon solde", "Parler à un agent"]
                if not en
                else ["Moov Money *555#", "My balance", "Talk to an agent"]
            ),
            "cards": [],
            "engine": "account-transfer-guide",
        }

    return {
        "message": "",
        "spoken": "",
        "escalate": False,
        "quickReplies": [],
        "cards": [],
        "engine": "none",
    }
