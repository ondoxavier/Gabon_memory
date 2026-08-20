"use client";

import { useState } from "react";
import { Delete, X } from "lucide-react";
import SandboxBadge from "./SandboxBadge";

export type PendingMoneyAction = {
  type: "transfer" | "cash_out" | "airtime" | "bill";
  amount: number;
  currency?: string;
  label: string;
  ussdMenu?: string;
  recipient?: string;
  recipientName?: string;
  agencyId?: string;
  agencyName?: string;
  provider?: string;
  reference?: string;
  product?: string;
};

type Props = {
  action: PendingMoneyAction;
  submitting?: boolean;
  error?: string;
  onCancel: () => void;
  onConfirm: (pin: string) => void;
};

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "del"] as const;

function destLabel(action: PendingMoneyAction) {
  return action.recipientName || action.recipient || action.agencyName || action.provider || "—";
}

function formatMeter(ref: string) {
  const digits = ref.replace(/\D/g, "");
  if (digits.length >= 9 && digits.length <= 13) {
    return digits.replace(/(\d{3})(?=\d)/g, "$1 ").trim();
  }
  return ref;
}

function recapRows(action: PendingMoneyAction) {
  const amount = `${action.amount.toLocaleString("fr-FR")} FCFA`;
  if (action.type === "cash_out") {
    return [
      { dt: "Montant", dd: amount },
      { dt: "Matricule", dd: action.agencyId || "—" },
      { dt: "Point / agent", dd: action.agencyName || destLabel(action) },
    ];
  }
  if (action.type === "bill") {
    return [
      { dt: "Montant", dd: amount },
      { dt: "Facturier", dd: action.provider || "—" },
      {
        dt: /^\d{9,13}$/.test((action.reference || "").replace(/\D/g, "")) ? "Compteur" : "Référence",
        dd: action.reference ? formatMeter(action.reference) : "—",
      },
    ];
  }
  return [
    { dt: "Montant", dd: amount },
    { dt: "Bénéficiaire", dd: destLabel(action) },
  ];
}

export default function UssdPinModal({ action, submitting, error, onCancel, onConfirm }: Props) {
  const [pin, setPin] = useState("");

  const push = (digit: string) => {
    if (submitting) return;
    setPin((current) => (current.length >= 4 ? current : current + digit));
  };

  const submit = () => {
    if (pin.length !== 4 || submitting) return;
    onConfirm(pin);
    setPin("");
  };

  return (
    <div className="ussd-overlay" role="dialog" aria-modal="true" aria-labelledby="ussd-title">
      <div className="ussd-phone">
        <header className="ussd-bar">
          <span>Moov Money</span>
          <b>{action.ussdMenu || "*555#"}</b>
          <button type="button" className="ussd-close" onClick={onCancel} aria-label="Fermer">
            <X size={16} />
          </button>
        </header>
        <SandboxBadge detail="simulation USSD, aucun mouvement réel tant que le PIN n’est pas validé." />
        <p id="ussd-title" className="ussd-title">
          {action.label}
        </p>
        <dl className="ussd-recap">
          {recapRows(action).map((row) => (
            <div key={row.dt}>
              <dt>{row.dt}</dt>
              <dd>{row.dd}</dd>
            </div>
          ))}
        </dl>
        <p className="ussd-hint">Saisissez votre code PIN à 4 chiffres. Ayem ne le voit jamais.</p>
        <div className="ussd-dots" aria-hidden>
          {[0, 1, 2, 3].map((i) => (
            <i key={i} className={pin.length > i ? "on" : ""} />
          ))}
        </div>
        {error ? <p className="ussd-error">{error}</p> : null}
        <div className="ussd-pad">
          {KEYS.map((key, index) =>
            key === "" ? (
              <span key={`empty-${index}`} />
            ) : key === "del" ? (
              <button
                key="del"
                type="button"
                onClick={() => setPin((current) => current.slice(0, -1))}
                aria-label="Effacer"
              >
                <Delete size={18} />
              </button>
            ) : (
              <button key={key} type="button" onClick={() => push(key)}>
                {key}
              </button>
            ),
          )}
        </div>
        <button type="button" className="primary full" disabled={pin.length !== 4 || submitting} onClick={submit}>
          {submitting ? "Validation…" : "Valider"}
        </button>
      </div>
    </div>
  );
}
