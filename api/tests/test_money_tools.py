"""Outils Money sandbox : extraire, proposer, ne jamais débiter sans PIN."""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.assistant import compose_chat  # noqa: E402
from app.intents import classify  # noqa: E402
from app.money_tools import handle_utterance, resolve_contact  # noqa: E402


JEAN = "user-jean-direl"
LOCKED = "user-christian-beyeme"


def test_resolve_papa_and_koumba():
    papa = resolve_contact(JEAN, "papa")
    koumba = resolve_contact(JEAN, "koumba")
    assert papa and papa["phone"] == "06555112"
    assert koumba and koumba["phone"].startswith("06")


def test_send_to_papa_proposes_transfer():
    out = handle_utterance("Envoie 5000 à papa", JEAN)
    assert out["engine"] == "money-propose"
    pending = out["pendingAction"]
    assert pending["type"] == "transfer"
    assert pending["amount"] == 5000
    assert pending["recipient"] == "06555112"
    assert out["message"].lower().find("jamais") >= 0
    assert "2410" not in out["message"]


def test_send_to_number():
    out = handle_utterance("Transfère 15000 au 06555112", JEAN)
    assert out["pendingAction"]["recipient"] == "06555112"
    assert out["pendingAction"]["amount"] == 15000


def test_cash_out_bessieux():
    out = handle_utterance("Retrait 20000 à Bessieux", JEAN)
    assert out["pendingAction"]["type"] == "cash_out"
    assert out["pendingAction"]["agencyId"] == "M001"


def test_cash_out_matricule():
    out = handle_utterance("Retrait 20000 M001", JEAN)
    assert out["pendingAction"]["type"] == "cash_out"
    assert out["pendingAction"]["agencyId"] == "M001"


def test_cash_out_new_matricule():
    out = handle_utterance("Retrait 20000 MXXXA", JEAN)
    assert out["pendingAction"]["agencyId"] == "MXXXA"


def test_cash_out_unknown_new_agent():
    out = handle_utterance("Retrait 15000 M009", JEAN)
    assert out["pendingAction"]["agencyId"] == "M009"
    assert "M009" in out["pendingAction"]["label"]


def test_cash_out_invalid_matricule_clarifies():
    out = handle_utterance("Retrait 20000 XYZ", JEAN)
    assert out["pendingAction"] is None
    assert out["engine"] == "money-clarify"
    assert "matricule" in out["message"].lower()


def test_cash_out_agent_is_not_escalate():
    assert classify("Retrait 20000 agent Moov M001") == "money"
    assert classify("Parler à un agent") == "escalate"


def test_electricity_meter():
    out = handle_utterance("Payer électricité 15000 compteur 123 456 789 890", JEAN)
    assert out["pendingAction"]["type"] == "bill"
    assert out["pendingAction"]["provider"] == "SEEG"
    assert out["pendingAction"]["reference"] == "123456789890"


def test_electricity_recent_meter():
    out = handle_utterance("Payer électricité 15000 avec le compteur récent", JEAN)
    assert out["pendingAction"]["type"] == "bill"
    assert out["pendingAction"]["reference"] == "123456789890"


def test_buy_pass_data():
    out = handle_utterance("Achete un Pass Data", JEAN)
    assert out["pendingAction"]["type"] == "airtime"
    assert out["pendingAction"]["amount"] == 3000
    assert out["pendingAction"]["product"] == "pass-data"


def test_missing_amount_clarifies():
    out = handle_utterance("Envoie de l'argent à papa", JEAN)
    assert out["pendingAction"] is None
    assert out["engine"] == "money-clarify"


def test_login_required():
    out = handle_utterance("Envoie 5000 à papa", None)
    assert out["pendingAction"] is None
    assert out["engine"] == "money-login"


def test_pin_spoken_in_chat_refused():
    out = handle_utterance("envoie 5000 à papa pin 1234", JEAN)
    assert out["engine"] == "money-pin-refuse"
    assert out["pendingAction"] is None
    assert classify("envoie 5000 à papa pin 1234") == "money"


def test_locked_pin_escalates(monkeypatch):
    """Le jeu de démonstration n'a plus de PIN verrouillé (14 oct. 2026) : simulé ici."""
    from app import money_tools

    real = money_tools.accounts.account_summary

    def locked(user_id):
        summary = real(user_id)
        return {**summary, "pinStatus": "locked"} if summary else summary

    monkeypatch.setattr(money_tools.accounts, "account_summary", locked)
    out = handle_utterance("Envoie 5000 à koumba", LOCKED)
    assert out["escalate"] is True
    assert out["pendingAction"] is None


def test_admin_demo_account_can_operate_its_own_wallet():
    """Décision du 14 oct. 2026 : le compte administrateur de démonstration est aussi un client."""
    out = handle_utterance("Envoie 5000 à maman", LOCKED)
    assert out["pendingAction"] and out["pendingAction"]["recipient"] == "06555113"
    from app.intents import role_gate

    assert role_gate("ADMIN", "money", kind="transaction", text="Envoie 5000 à maman") == "allow"
    assert role_gate("AGENT", "money", kind="transaction", text="Envoie 5000 à maman") == "refuse"


def test_send_to_parents_is_transfer_not_cash_out():
    """Régression : « mes » ne doit pas devenir le matricule MES."""
    out = handle_utterance("Je veux envoyer 5000 à mes parents", JEAN)
    assert out["engine"] == "money-propose"
    pending = out["pendingAction"]
    assert pending["type"] == "transfer"
    assert pending.get("agencyId") != "MES"
    assert pending["recipient"] == "06555112"


def test_send_money_to_parents_without_amount_clarifies_transfer():
    out = handle_utterance("Je veux envoyer de l'argent à mes parents", JEAN)
    assert out["engine"] in {"money-clarify", "money-propose"}
    assert out.get("pendingAction") is None or out["pendingAction"]["type"] == "transfer"
    assert "matricule" not in (out.get("message") or "").lower()
    assert "retrait" not in (out.get("message") or "").lower()


def test_mes_is_not_a_matricule():
    from app.money_tools import _extract_matricule, is_matricule

    assert _extract_matricule("envoyer 5000 à mes parents") is None
    assert not is_matricule("mes")
    assert not is_matricule("MES")
    assert is_matricule("M001")
    assert is_matricule("MXXXA")


def test_compose_chat_exposes_pending_action():
    out = compose_chat(
        "Envoie 5000 à papa",
        conversation_id=None,
        user_id=JEAN,
        language_hint="auto",
        include_audio=False,
    )
    assert out.pendingAction
    assert out.pendingAction["type"] == "transfer"
    assert "menu *555#" in out.message.lower() or "*555#" in out.message


def test_faq_pass_data_not_a_purchase():
    assert classify("Comment activer un Pass Data ?") != "money"
    from app.nlu import classify_request

    assert classify_request("Comment activer un Pass Data ?").kind == "information"


def test_french_money_reply_has_no_fang_close():
    out = compose_chat(
        "Envoie 5000 à papa",
        conversation_id=None,
        user_id=JEAN,
        language_hint="auto",
        include_audio=False,
    )
    assert out.detectedLanguage == "fr"
    assert "bele dzam" not in out.message.lower()


# ——— Demandes agentiques du 14 oct. 2026 (répertoire élargi, marchands M0001, data) ———

XAVIER = "user-xavier-ondo"


def test_send_to_maman_is_a_transfer_not_a_cash_out():
    """Régression : « maman » était lu comme le matricule MAMAN (retrait chez « Agent MAMAN »)."""
    from app.money_tools import is_matricule

    assert not is_matricule("MAMAN") and not is_matricule("maman")
    out = handle_utterance("Envoie 5000 francs à maman", JEAN)
    pending = out["pendingAction"]
    assert pending["type"] == "transfer"
    assert pending["recipient"] == "06555113"
    assert pending["recipientName"] == "Maman"


def test_every_demo_beneficiary_is_reachable_by_name():
    for name, phone in (("Obone", "06555114"), ("Vanessa", "06555115"), ("Prince", "06555116"),
                        ("Bela", "06555117"), ("Xavier", "06123458"), ("ma mère", "06555113")):
        out = handle_utterance(f"Envoie 2000 à {name}", JEAN)
        assert out["pendingAction"] and out["pendingAction"]["recipient"] == phone, (name, out.get("message"))
    out = handle_utterance("Envoie 2000 à Jean", XAVIER)
    assert out["pendingAction"]["recipient"] == "06123456"


def test_unknown_name_asks_with_the_real_directory():
    out = handle_utterance("Envoie 2000 à Paul", JEAN)
    assert out["pendingAction"] is None
    assert "Maman" in out["message"] and "Obone" in out["message"]


def test_cash_out_from_a_given_merchant_code():
    for phrase in ("Je veux retirer 20000 francs chez le marchand M0001", "Retrait de 20000 au marchand M 0001"):
        out = handle_utterance(phrase, JEAN)
        pending = out["pendingAction"]
        assert pending["type"] == "cash_out", phrase
        assert pending["agencyId"] == "M0001"
        assert pending["agencyName"] == "Marchand M0001"
    known = handle_utterance("Retirer 10000 chez MXXXA", JEAN)["pendingAction"]
    assert known["agencyId"] == "MXXXA"


def test_data_and_airtime_amounts_for_self_and_contacts():
    data = handle_utterance("Achète un forfait data de 2000 francs", JEAN)["pendingAction"]
    assert data["type"] == "airtime" and data["product"] == "pass-data" and data["amount"] == 2000
    assert data["recipient"] == "06123456" and "recipientName" not in data
    credit = handle_utterance("Recharge 1000 francs de crédit à maman", JEAN)["pendingAction"]
    assert credit["type"] == "airtime" and credit["product"] == "airtime"
    assert credit["recipient"] == "06555113" and credit["label"] == "Recharge crédit pour Maman"
    gift = handle_utterance("Achète un forfait data de 2000 pour Obone", JEAN)["pendingAction"]
    assert gift["product"] == "pass-data" and gift["recipient"] == "06555114"


def test_spoken_amounts_and_transfer_verbs():
    """Transcription vocale : montants en toutes lettres, « transfère », « vire »."""
    from app.money_tools import _amount_in_words

    assert _amount_in_words("deux mille cinq cents francs") == 2500
    assert _amount_in_words("quatre-vingt mille") == 80000
    assert _amount_in_words("à un ami") is None
    for phrase, phone, amount in (("Envoie deux mille francs à Vanessa", "06555115", 2000),
                                  ("Transfère 10000 à Prince", "06555116", 10000),
                                  ("Je vire cinq mille à Bela", "06555117", 5000)):
        pending = handle_utterance(phrase, JEAN)["pendingAction"]
        assert pending["type"] == "transfer" and pending["recipient"] == phone and pending["amount"] == amount, phrase


def test_phone_contact_name_from_the_device_picker():
    """L'application ajoute « au 06… (Nom) » : le nom sert au libellé, le numéro au virement."""
    pending = handle_utterance("Envoie 5000 au 06223344 (Paul Mba)", JEAN)["pendingAction"]
    assert pending["type"] == "transfer" and pending["recipient"] == "06223344"
    assert pending["recipientName"] == "Paul Mba"
    topup = handle_utterance("Recharge 1000 de crédit au 06223344 (Paul Mba)", JEAN)["pendingAction"]
    assert topup["type"] == "airtime" and topup["recipient"] == "06223344" and topup["recipientName"] == "Paul Mba"


# ——— Ayem hors de l'application (15 oct. 2026) : oui ou non d'abord, libellés sans redite ———


def test_sufficiency_question_answers_yes_before_the_proposal():
    out = handle_utterance(
        "Ayem, ai-je suffisamment dans mon solde pour envoyer 20000 francs à maman ? Si oui, initie l'envoi", JEAN
    )
    assert out["engine"] == "money-propose"
    assert out["message"].startswith("Oui, votre solde le permet.")
    assert out["pendingAction"]["recipient"] == "06555113"


def test_sufficiency_question_answers_no_without_proposal():
    out = handle_utterance("Est-ce que j'ai assez pour envoyer 2 000 000 francs au 06223344 ?", JEAN)
    assert out["engine"] == "money-insufficient"
    assert out["message"].startswith("Non.")
    assert out["pendingAction"] is None


def test_plain_request_has_no_yes_lead():
    out = handle_utterance("Envoie 5000 à maman", JEAN)
    assert not out["message"].startswith("Oui")


def test_proposal_does_not_repeat_the_destination():
    transfer = handle_utterance("Envoie 20000 à maman", JEAN)["message"]
    assert transfer.count("Maman") == 1, transfer
    cash = handle_utterance("Ok Ayem, je suis devant le marchand M0001, initie un retrait de 15000 francs", JEAN)
    assert cash["pendingAction"]["agencyId"] == "M0001"
    assert cash["message"].count("Marchand M0001") == 1, cash["message"]


def test_phone_is_not_glued_to_the_following_amount():
    """Régression : « au 06223344 7500 » donnait un envoi de 500 au 062233447."""
    pending = handle_utterance("Envoie au 06223344 7500", JEAN)["pendingAction"]
    assert pending["recipient"] == "06223344" and pending["amount"] == 7500
    spaced = handle_utterance("Envoie au 06 22 33 44 5000 francs", JEAN)["pendingAction"]
    assert spaced["recipient"] == "06223344" and spaced["amount"] == 5000
    shared = handle_utterance("Envoie au 06555113 (Maman) 5000 francs", JEAN)["pendingAction"]
    assert shared["recipient"] == "06555113" and shared["amount"] == 5000 and shared["recipientName"] == "Maman"
