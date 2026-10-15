"""Intents compte / escalade / offres — réponses structurées pour le chat UI."""

from __future__ import annotations

import re
from typing import Any

from app import mock_accounts as accounts
from app import money_tools
from app import ticket_tools
from app.security import DEFAULT_ROLE, normalize_role

# --- Privilèges par rôle (appliqués dans le code, jamais déduits du texte) -----
#
# Liste blanche des intentions de compte que chaque rôle peut déclencher. Le
# rôle vient de l'acteur vérifié (jeton), jamais d'une phrase du type « je suis
# conseiller ». Conseiller et administrateur n'ont aucun portefeuille personnel
# dans l'assistant et ne lancent aucune opération Moov Money.
ALL_ACCOUNT_INTENTS = frozenset(
    {"money", "ticket_status", "escalate", "puk", "pin", "balance", "transactions", "offers"}
)
ROLE_INTENTS: dict[str, frozenset[str]] = {
    "CUSTOMER": ALL_ACCOUNT_INTENTS,
    # Le catalogue d'offres est une information générale, sans donnée nominative.
    "AGENT": frozenset({"offers"}),
    # L'administrateur de démonstration est aussi un client : son propre portefeuille.
    "ADMIN": ALL_ACCOUNT_INTENTS,
}
# Intentions qui, posées comme une question générale (« comment débloquer un
# PIN ? »), relèvent de la base de connaissances plutôt que d'un refus.
_INFORMABLE = frozenset({"puk", "pin", "balance", "transactions", "ticket_status", "escalate"})
# Une opération Moov Money n'est jamais informable : elle est refusée hors client.
OPERATION_INTENTS = frozenset({"money"})


def intent_allowed(role: str | None, intent: str | None) -> bool:
    if not intent:
        return True
    return intent in ROLE_INTENTS.get(normalize_role(role), ROLE_INTENTS[DEFAULT_ROLE])


def role_gate(
    role: str | None, intent: str | None, *, kind: str = "", text: str = "", language: str = "fr"
) -> str:
    """Décision serveur pour une intention : « allow », « inform » ou « refuse ».

    « inform » : l'intention est retirée et la question passe à la base de
    connaissances (question générale d'un conseiller sur le PIN, par exemple).

    Hors client, seule une demande d'EXÉCUTION d'opération (« je veux envoyer »,
    « transfère », « paie pour moi ») est refusée ; une demande d'aide,
    d'explication ou de brouillon de réponse qui parle d'un transfert va à la base
    de connaissances. En langue natale, la réponse est une fiche enregistrée qui
    n'exécute rien : jamais de refus de rôle (et les particules fang « ma », « me »
    ne sont pas des possessifs français).
    """
    if normalize_role(role) != DEFAULT_ROLE and (intent or kind == "transaction") and is_help_request(text):
        # Brouillon de réponse ou explication d'un membre de l'équipe (même l'administrateur,
        # qui a aussi son portefeuille) : la base de connaissances, jamais une opération ni
        # les données de son propre compte.
        return "inform"
    if intent_allowed(role, intent) and not (
        kind == "transaction" and not intent_allowed(role, "money")
    ):
        return "allow"
    from app.language import VERNACULAR_LANGS

    if language in VERNACULAR_LANGS:
        return "inform"
    if intent in OPERATION_INTENTS or kind == "transaction":
        return "inform" if is_help_request(text) else "refuse"
    if intent == "puk":
        return "inform"
    if intent in _INFORMABLE:
        from app.nlu import _is_info_question

        if is_help_request(text):
            # Brouillon de réponse ou explication : la demande citée du client
            # (« je veux… », « mon solde ») n'est pas celle du conseiller.
            return "inform"
        if _FIRST_PERSON.search(text or ""):
            # « Quel est mon solde ? » : une demande sur le compte de l'acteur, qui
            # n'en a pas dans cet espace. Refus clair plutôt qu'une réponse vague.
            return "refuse"
        return "inform" if _is_info_question(text) else "refuse"
    return "refuse"


# Possessifs et pronoms de la première personne (français, anglais). « me » n'y
# figure pas : en français c'est un pronom complément (« comment me connecter ? »),
# et en anglais « show me my balance » porte déjà « my ».
_FIRST_PERSON = re.compile(
    r"(?i)\b(mon|ma|mes|moi|my|mine)\b|\bj['’]|\bje\b|\bi\b|\bi['’]"
)

# Demande d'aide, d'explication ou de brouillon : elle prime sur l'opération que
# cite le dossier (« Proposez une réponse au client pour ce dossier : il veut
# transférer… »). Rien n'est exécuté : l'espace n'a aucun portefeuille.
_HELP_OR_DRAFT = re.compile(
    r"(?i)\b(r[ée]dige[rz]?|r[ée]daction|propose[rz]? une r[ée]ponse|sugg[ée]re[rz]? une r[ée]ponse|brouillon|"
    r"r[ée]ponse (écrite |ecrite )?(au|pour le) client|r[ée]pondre au client|aide[rz]? à la r[ée]daction|"
    r"aide[rz]? a la r[ée]daction|explique[rz]?|expliquer|comment|how (to|do|does|can)|proc[ée]dure|d[ée]marche|"
    r"quelles? (sont|est) (les|la) (étapes?|etapes?|frais|conditions?)|draft|pour ce dossier|du dossier)\b"
)


def is_help_request(text: str | None) -> bool:
    """Demande d'aide, d'explication ou de brouillon de réponse (et non d'exécution).

    Tout autre message qui porte une opération (« Envoie 5000 FCFA au 06… »,
    « Je veux transférer… », « paie pour moi ») est traité comme une demande
    d'exécution, refusée hors client.
    """
    return bool(_HELP_OR_DRAFT.search(text or ""))


def role_refusal(role: str | None, intent: str | None, language: str = "fr", *, kind: str = "") -> dict[str, Any]:
    """Refus clair, en français (ou en anglais), de ce que le rôle n'autorise pas."""
    role = normalize_role(role)
    en = language == "en"
    operation = intent in OPERATION_INTENTS or kind == "transaction"
    agent = role == "AGENT"
    if operation:
        if en:
            msg = (
                "In this space I do not start any Moov Money operation (transfer, cash-out or bill payment). "
                + ("The customer completes it from their own phone and confirms it in the *555# menu. "
                   "I can help you explain the steps." if agent else
                   "I can tell you how the service works and answer frequently asked questions.")
            )
        else:
            msg = (
                "Dans cet espace, je ne lance aucune opération Moov Money (transfert, retrait ou paiement de facture). "
                + ("Le client la réalise lui-même depuis son téléphone et la confirme dans le menu *555#. "
                   "Je peux vous aider à lui expliquer la démarche." if agent else
                   "Je peux vous renseigner sur le fonctionnement du service et les questions fréquentes.")
            )
    elif intent == "escalate":
        if en:
            msg = (
                "Customer cases are handled from your advisor space. I can help you summarise a request or draft a reply."
                if agent else
                "Cases are followed from the administration space. I can tell you how the service works."
            )
        else:
            msg = (
                "Les dossiers des clients se traitent depuis votre espace conseiller. "
                "Je peux vous aider à résumer une demande ou à préparer une réponse."
                if agent else
                "Les dossiers se suivent depuis l’espace d’administration. "
                "Je peux vous renseigner sur le fonctionnement du service."
            )
    else:
        if en:
            msg = (
                "This space gives access to no personal wallet. For a customer’s situation, open their case "
                "from your advisor space; I can help you draft the reply."
                if agent else
                "This space gives access to no wallet and no personal customer data. "
                "I can tell you how the service works and answer frequently asked questions."
            )
        else:
            msg = (
                "Cet espace ne donne accès à aucun portefeuille personnel. Pour la situation d’un client, "
                "ouvrez son dossier depuis votre espace conseiller ; je peux vous aider à rédiger la réponse."
                if agent else
                "Cet espace ne donne accès à aucun portefeuille ni à aucune donnée nominative de client. "
                "Je peux vous renseigner sur le fonctionnement du service et les questions fréquentes."
            )
    return {
        "message": msg,
        "spoken": msg,
        "escalate": False,
        "escalateReason": "",
        "quickReplies": [],
        "cards": [],
        "pendingAction": None,
        "engine": "role-refused",
    }


def classify(message: str) -> str | None:
    """Routage handler après classification d’acte (transaction / info / conversation)."""
    from app.nlu import classify_request

    return classify_request(message or "").handler


def _quick_fr(*items: str) -> list[str]:
    return list(items)


def handle_intent(
    intent: str,
    user_id: str | None,
    language: str = "fr",
    utterance: str = "",
    role: str = DEFAULT_ROLE,
) -> dict[str, Any]:
    # Défense en profondeur : même appelé directement, un handler ne sert pas
    # une intention que le rôle n'autorise pas.
    if not intent_allowed(role, intent):
        return role_refusal(role, intent, language)
    en = language == "en"
    fang = language == "fang"
    summary = accounts.account_summary(user_id)
    cards: list[dict[str, Any]] = []
    escalate = False
    escalate_reason = ""

    if intent == "money":
        return money_tools.handle_utterance(utterance or "", user_id, language=language)

    if intent == "ticket_status":
        return ticket_tools.handle_utterance(utterance or "", user_id, language=language)

    if intent == "escalate":
        escalate = True
        escalate_reason = "Demande explicite d’un conseiller"
        if fang:
            msg = (
                "Ma yem. Ma kobo ticket, conseiller Moov Money e yen. Ayem e dzam."
            )
        elif en:
            msg = (
                "I’ve got this. I’m opening a case and a Moov Money advisor will call you back."
            )
        else:
            msg = (
                "C’est noté, je m’en occupe. J’ouvre le dossier et un conseiller Moov Money vous recontacte."
            )
        return {
            "message": msg,
            "spoken": msg,
            "escalate": True,
            "escalateAuto": True,
            "escalateReason": escalate_reason,
            "quickReplies": (
                ["Solde", "Pass Data *555*4#"]
                if fang
                else _quick_fr("Mon solde", "Envoyer de l’argent")
                if not en
                else ["My balance", "See offers"]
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
                else ["Mes transactions", "Envoyer de l’argent", "Parler à un agent"]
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
                else ["Mon solde", "Envoyer de l’argent", "Parler à un agent"]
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
                "Mbolo. MVP Moov Money : Pass Data *555*4#. "
                "Forfait *222# e ne hors focus — o ne kobo agent."
            )
        elif en:
            msg = (
                "On Moov Money, activate a Data Pass with *555*4# or the app. "
                "Voice+data plans (*222#) are out of this MVP focus — I can open an advisor case. "
                "Never share your PIN."
            )
        else:
            msg = (
                "Sur Moov Money, un Pass Data s’active via *555*4# ou l’app. "
                "Les forfaits voix+data (*222#) sont hors focus de ce MVP — "
                "je peux ouvrir un dossier conseiller si besoin. "
                "Ne communiquez jamais votre PIN."
            )
        return {
            "message": msg,
            "spoken": msg,
            "escalate": False,
            "quickReplies": (
                ["Solde", "Ma koumou mwan", "Agent"]
                if fang
                else ["Mon solde", "Envoyer de l’argent", "Parler à un agent"]
                if not en
                else ["My balance", "Send money", "Talk to an agent"]
            ),
            "cards": cards,
            "engine": "account-offers",
        }

    return {
        "message": "",
        "spoken": "",
        "escalate": False,
        "quickReplies": [],
        "cards": [],
        "engine": "none",
    }
