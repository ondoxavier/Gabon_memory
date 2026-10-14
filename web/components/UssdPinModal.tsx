"use client";

import { useState } from "react";
import { Delete, X } from "lucide-react";
import SandboxBadge from "./SandboxBadge";
import { useDialogFocus } from "./assist/useDialogFocus";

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

/** Valeur absente : écrite en toutes lettres, un tiret seul ne se lit pas. */
const NONE = "Non précisé";

function destLabel(action: PendingMoneyAction) {
  return action.recipientName || action.recipient || action.agencyName || action.provider || NONE;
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
      { dt: "Matricule", dd: action.agencyId || NONE },
      { dt: "Point / agent", dd: action.agencyName || destLabel(action) },
    ];
  }
  if (action.type === "bill") {
    return [
      { dt: "Montant", dd: amount },
      { dt: "Facturier", dd: action.provider || NONE },
      {
        dt: /^\d{9,13}$/.test((action.reference || "").replace(/\D/g, "")) ? "Compteur" : "Référence",
        dd: action.reference ? formatMeter(action.reference) : NONE,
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
  // Le focus entre dans le dialogue, Échap l'annule, la tabulation y reste.
  const dialogRef = useDialogFocus<HTMLDivElement>(true, onCancel);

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
    <div className="ussd-overlay">
      <div
        ref={dialogRef}
        className="ussd-phone"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ussd-title"
        aria-describedby="ussd-hint"
        onKeyDown={(event) => {
          // Clavier physique : chiffres, effacement et validation, sans passer par la souris.
          if (/^[0-9]$/.test(event.key)) {
            event.preventDefault();
            push(event.key);
          } else if (event.key === "Backspace") {
            event.preventDefault();
            setPin((current) => current.slice(0, -1));
          } else if (event.key === "Enter" && pin.length === 4) {
            event.preventDefault();
            submit();
          }
        }}
      >
        <header className="ussd-bar">
          <span>Moov Money</span>
          <b>{action.ussdMenu || "*555#"}</b>
          <button type="button" className="ussd-close" onClick={onCancel} aria-label="Annuler l’opération">
            <X size={20} aria-hidden />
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
        <p id="ussd-hint" className="ussd-hint">
          Saisissez votre code PIN à 4 chiffres. Ayem ne le voit jamais.
        </p>
        <p className="ussd-count" aria-live="polite">
          {pin.length === 0 ? "Aucun chiffre saisi." : `${pin.length} chiffre${pin.length > 1 ? "s" : ""} sur 4.`}
        </p>
        <div className="ussd-dots" aria-hidden>
          {[0, 1, 2, 3].map((i) => (
            <i key={i} className={pin.length > i ? "on" : ""} />
          ))}
        </div>
        {error ? (
          <p className="ussd-error" role="alert">
            {error}
          </p>
        ) : null}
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
                <Delete size={20} aria-hidden />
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
