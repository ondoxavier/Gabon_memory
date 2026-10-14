"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { startAuthentication } from "@simplewebauthn/browser";
import { ArrowLeft, Check, ChevronRight, Clock3, CreditCard, FileText, KeyRound, ScanLine, Send, Smartphone, Users } from "lucide-react";
import { api, formatDateTime, formatXaf, newIdempotencyKey } from "../../lib/api-client";
import { BILL_PROVIDERS } from "../../lib/schemas/payments";
import SandboxBadge from "../SandboxBadge";
import { ErrorState, LoadingState } from "../StateViews";

type Notify = (message: string) => void;

type ContactsManager = { select: (props: string[], options?: { multiple?: boolean }) => Promise<{ name?: string[]; tel?: string[] }[]> };

/** Sélecteur de contacts du navigateur (Chrome Android, PWA) : un contact, choisi par la personne. */
function contactsManager(): ContactsManager | null {
  if (typeof navigator === "undefined") return null;
  const manager = (navigator as Navigator & { contacts?: ContactsManager }).contacts;
  return manager && typeof manager.select === "function" ? manager : null;
}

/** Numéro gabonais à huit ou neuf chiffres (indicatif 241 retiré), sinon null. */
function gabonDigits(raw: string): string | null {
  let digits = (raw || "").replace(/\D/g, "");
  if (digits.startsWith("241") && digits.length > 9) digits = digits.slice(3);
  if (digits.length === 8 && /^[1-7]/.test(digits)) digits = `0${digits}`;
  return /^0[1-7]\d{6,7}$/.test(digits) ? digits : null;
}
type Flow = "menu" | "transfer" | "airtime" | "bill" | "history";

type Balance = { available: number; currency: string; updatedAt: string; simulated?: boolean };
type Movement = { id: string; reference: string; label: string; amount: number; direction: "DEBIT" | "CREDIT"; type: string; createdAt: string };
type Receipt = { reference: string; amount: number; status: string; createdAt: string; recipient?: string | null; provider?: string | null; simulated: boolean };
type ConfirmationMethod = { method: "webauthn" | "demo-code"; passkeyEnrolled: boolean; simulated: boolean };

const Field = ({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) => (
  <label className="field">
    <span>{label}</span>
    {children}
    {hint && <small>{hint}</small>}
  </label>
);

const Steps = ({ current, labels }: { current: number; labels: string[] }) => (
  <div className="stepper">
    {labels.map((label, index) => (
      <div className={index <= current ? "done" : ""} key={label}>
        <i>{index < current ? <Check size={14} /> : index + 1}</i>
        <span>{label}</span>
      </div>
    ))}
  </div>
);

export default function PaymentsModule({ notify }: { notify: Notify }) {
  const [flow, setFlow] = useState<Flow>("menu");
  const [step, setStep] = useState(0);
  const [recipient, setRecipient] = useState("");
  /** Nom du contact choisi dans le téléphone, transmis pour le libellé de l'opération. */
  const [contactName, setContactName] = useState("");
  const [contactsAvailable, setContactsAvailable] = useState(false);
  useEffect(() => setContactsAvailable(Boolean(contactsManager())), []);
  const [provider, setProvider] = useState<(typeof BILL_PROVIDERS)[number] | "">("");
  const [reference, setReference] = useState("");
  const [amount, setAmount] = useState("");
  const [code, setCode] = useState("");
  const [receipt, setReceipt] = useState<Receipt>();
  const [submitting, setSubmitting] = useState(false);
  const [confirmError, setConfirmError] = useState<{ message: string; retryAfterMs?: number }>();
  const [idempotencyKey, setIdempotencyKey] = useState<string>();

  const [balance, setBalance] = useState<Balance>();
  const [movements, setMovements] = useState<Movement[]>([]);
  const [confirmation, setConfirmation] = useState<ConfirmationMethod>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(undefined);
    const [balanceResult, movementsResult, methodResult] = await Promise.all([
      api.get<Balance>("/api/moov-money/balance"),
      api.get<{ items: Movement[] }>("/api/moov-money/transactions"),
      api.get<ConfirmationMethod>("/api/payments/confirmation"),
    ]);
    if (!balanceResult.ok) setError(balanceResult.error);
    else setBalance(balanceResult.data);
    if (movementsResult.ok) setMovements(movementsResult.data.items ?? []);
    if (methodResult.ok) setConfirmation(methodResult.data);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const numericAmount = Number(amount || 0);
  const insufficient = Boolean(balance && numericAmount > balance.available);

  const operation = useMemo(() => {
    if (flow === "bill") return { type: "bill" as const, provider: provider || BILL_PROVIDERS[0], reference, amount: numericAmount };
    if (flow === "airtime") return { type: "airtime" as const, recipient, amount: numericAmount };
    return { type: "transfer" as const, recipient, amount: numericAmount };
  }, [flow, provider, reference, recipient, numericAmount]);

  const reset = () => {
    setFlow("menu");
    setStep(0);
    setRecipient("");
    setProvider("");
    setReference("");
    setAmount("");
    setCode("");
    setReceipt(undefined);
    setConfirmError(undefined);
    setIdempotencyKey(undefined);
  };

  /**
   * La confirmation forte est obligatoire. Elle passe par la passkey de
   * l'appareil, et bascule sur le code de démonstration uniquement quand aucune
   * passkey n'est enrôlée sur le compte.
   */
  const obtainConfirmationToken = async (): Promise<string> => {
    if (confirmation?.passkeyEnrolled) {
      const options = await api.post<{ options: PublicKeyCredentialRequestOptionsJSON }>("/api/webauthn/authenticate/options", { context: operation });
      if (!options.ok) throw new Error(options.error);
      const credential = await startAuthentication({ optionsJSON: options.data.options });
      const verification = await api.post<{ confirmationToken?: string }>("/api/webauthn/authenticate/verify", { response: credential });
      if (!verification.ok || !verification.data.confirmationToken) throw new Error(verification.ok ? "Confirmation biométrique incomplète." : verification.error);
      return verification.data.confirmationToken;
    }

    const issued = await api.post<{ confirmationToken: string }>("/api/payments/confirmation", { operation, code });
    if (!issued.ok) throw new Error(issued.error);
    return issued.data.confirmationToken;
  };

  const confirm = async () => {
    setSubmitting(true);
    setConfirmError(undefined);
    try {
      const confirmationToken = await obtainConfirmationToken();
      // Clé stable sur toute la durée de cette confirmation : une relance après
      // timeout/503 réutilise la même clé pour ne jamais débiter deux fois.
      const key = idempotencyKey ?? newIdempotencyKey();
      if (!idempotencyKey) setIdempotencyKey(key);
      const endpoint =
        flow === "bill" ? "/api/moov-money/bills" : flow === "airtime" ? "/api/moov-money/airtime" : "/api/moov-money/transactions";
      const body =
        flow === "bill"
          ? { provider, reference, amount: numericAmount, confirmationToken, idempotencyKey: key }
          : { recipient, recipientName: contactName || undefined, amount: numericAmount, confirmationToken, idempotencyKey: key };

      const result = await api.post<Receipt>(endpoint, body);
      if (!result.ok) {
        if (result.retryable) setConfirmError({ message: result.error, retryAfterMs: result.retryAfterMs });
        else notify(result.error);
        return;
      }
      setReceipt(result.data);
      notify("Opération confirmée.");
      await load();
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "L’opération n’a pas pu être exécutée.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <LoadingState label="Chargement de votre portefeuille…" />;
  if (error && !balance) return <ErrorState message={error} onRetry={load} />;

  if (flow === "history") {
    return (
      <div className="workflow">
        <button className="back" onClick={reset} type="button">
          <ArrowLeft /> Paiements
        </button>
        {balance?.simulated && <SandboxBadge />}
        <section className="glass">
          <div className="section-title">
            <h3>Historique des opérations</h3>
            <span>{movements.length} opérations</span>
          </div>
          {movements.map((movement) => (
            <div className="row" key={movement.id}>
              <div>
                <b>{movement.label}</b>
                <small>
                  {formatDateTime(movement.createdAt)} · {movement.reference}
                </small>
              </div>
              <strong className={movement.direction === "CREDIT" ? "good" : ""}>
                {movement.direction === "CREDIT" ? "+" : "−"}
                {formatXaf(movement.amount)}
              </strong>
            </div>
          ))}
        </section>
      </div>
    );
  }

  if (flow === "menu") {
    return (
      <div className="workflow">
        {balance?.simulated && <SandboxBadge detail="le solde et les opérations sont simulés mais persistants." />}
        <div className="support-hero payment">
          <div>
            <p className="eyebrow">MOOV MONEY</p>
            <h2>{balance ? formatXaf(balance.available) : "—"}</h2>
            <p>Solde disponible · mis à jour {formatDateTime(balance?.updatedAt)}</p>
          </div>
          <CreditCard size={74} />
        </div>
        <div className="payment-menu">
          {(
            [
              ["transfer", Send, "Envoyer de l’argent", "Vers un numéro Moov Money"],
              ["airtime", Smartphone, "Acheter du crédit", "Pour vous ou un proche"],
              ["bill", FileText, "Payer une facture", "SEEG, Canal+ et partenaires"],
              ["history", Clock3, "Voir l’historique", "Transactions et reçus"],
            ] as const
          ).map(([id, Icon, title, text]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setFlow(id);
                setStep(0);
              }}
            >
              <span>
                <Icon />
              </span>
              <div>
                <b>{title}</b>
                <small>{text}</small>
              </div>
              <ChevronRight />
            </button>
          ))}
        </div>
        <section className="glass">
          <div className="section-title">
            <h3>Dernières opérations</h3>
            <button type="button" className="link" onClick={() => setFlow("history")}>
              Tout voir <ChevronRight size={15} />
            </button>
          </div>
          {movements.slice(0, 4).map((movement) => (
            <div className="row" key={movement.id}>
              <div>
                <b>{movement.label}</b>
                <small>{formatDateTime(movement.createdAt)}</small>
              </div>
              <strong className={movement.direction === "CREDIT" ? "good" : ""}>
                {movement.direction === "CREDIT" ? "+" : "−"}
                {formatXaf(movement.amount)}
              </strong>
            </div>
          ))}
        </section>
      </div>
    );
  }

  const labels = flow === "bill" ? ["Facturier", "Montant", "Confirmation"] : ["Bénéficiaire", "Montant", "Confirmation"];
  const targetLabel = flow === "bill" ? provider : recipient;

  return (
    <div className="workflow narrow">
      <button className="back" onClick={reset} type="button">
        <ArrowLeft /> Paiements
      </button>
      <Steps current={step} labels={labels} />
      <section className="glass form-card">
        {receipt ? (
          <div className="receipt">
            <span className="success">
              <Check />
            </span>
            <p className="eyebrow">OPÉRATION CONFIRMÉE</p>
            <h2>{formatXaf(receipt.amount)}</h2>
            <p>Le montant a été débité de votre portefeuille Moov Money.</p>
            <dl>
              <div>
                <dt>Référence</dt>
                <dd>{receipt.reference}</dd>
              </div>
              <div>
                <dt>Bénéficiaire</dt>
                <dd>{receipt.recipient || receipt.provider || "—"}</dd>
              </div>
              <div>
                <dt>Date</dt>
                <dd>{formatDateTime(receipt.createdAt)}</dd>
              </div>
              <div>
                <dt>Statut</dt>
                <dd className="good">Confirmée{receipt.simulated ? " (simulation)" : ""}</dd>
              </div>
            </dl>
            <button className="primary full" onClick={reset} type="button">
              Terminer
            </button>
          </div>
        ) : (
          <>
            {step === 0 && (
              <>
                <span className="form-icon">{flow === "bill" ? <FileText /> : <Users />}</span>
                <h2>{flow === "bill" ? "Choisissez le facturier" : "Qui est le bénéficiaire ?"}</h2>
                {flow === "bill" ? (
                  <>
                    <div className="provider-grid">
                      {BILL_PROVIDERS.map((entry) => (
                        <button key={entry} type="button" className={provider === entry ? "active" : ""} onClick={() => setProvider(entry)}>
                          {entry}
                        </button>
                      ))}
                    </div>
                    <Field label="Référence client" hint="Numéro de compteur, d’abonné ou de contrat.">
                      <input value={reference} onChange={(event) => setReference(event.target.value)} placeholder="Ex. 4410 8827" />
                    </Field>
                  </>
                ) : (
                  <Field label="Numéro Moov Money" hint="Format gabonais à 8 chiffres.">
                    <div className="phone-input">
                      <b>+241</b>
                      <input
                        inputMode="numeric"
                        value={recipient}
                        onChange={(event) => {
                          setContactName("");
                          setRecipient(event.target.value.replace(/[^0-9 ]/g, ""));
                        }}
                        placeholder="06 12 34 56"
                      />
                      {contactsAvailable && (
                        <button
                          type="button"
                          className="secondary"
                          aria-label="Choisir dans mes contacts"
                          onClick={async () => {
                            try {
                              const [picked] = await contactsManager()!.select(["name", "tel"], { multiple: false });
                              if (!picked) return;
                              const phone = (picked.tel || []).map(gabonDigits).find(Boolean);
                              if (!phone) return notify("Ce contact n’a pas de numéro gabonais.");
                              setRecipient(phone);
                              setContactName((picked.name || [])[0] || "");
                            } catch {
                              notify("Contacts indisponibles sur cet appareil.");
                            }
                          }}
                        >
                          <Users size={18} />
                        </button>
                      )}
                    </div>
                    {contactName && <small className="muted">{contactName}</small>}
                  </Field>
                )}
              </>
            )}

            {step === 1 && (
              <>
                <span className="form-icon">
                  <CreditCard />
                </span>
                <h2>Quel montant ?</h2>
                <Field label="Montant" hint={balance ? `Solde disponible : ${formatXaf(balance.available)}` : undefined}>
                  <div className="money-input">
                    <input inputMode="numeric" value={amount} onChange={(event) => setAmount(event.target.value.replace(/\D/g, ""))} placeholder="0" />
                    <b>FCFA</b>
                  </div>
                </Field>
                {insufficient && (
                  <p className="form-error" role="alert">
                    Le montant dépasse votre solde disponible.
                  </p>
                )}
              </>
            )}

            {step === 2 && (
              <>
                <span className="form-icon">
                  <ScanLine />
                </span>
                <h2>Confirmez l’opération</h2>
                {confirmation?.simulated && <SandboxBadge detail="la confirmation forte est simulée, aucune opération réelle ne sera exécutée." />}
                <div className="summary">
                  <div>
                    <span>{flow === "bill" ? "Facturier" : "Destinataire"}</span>
                    <b>{targetLabel || "—"}</b>
                  </div>
                  {flow === "bill" && (
                    <div>
                      <span>Référence</span>
                      <b>{reference}</b>
                    </div>
                  )}
                  <div>
                    <span>Montant</span>
                    <b>{formatXaf(numericAmount)}</b>
                  </div>
                  <div>
                    <span>Frais</span>
                    <b>0 FCFA</b>
                  </div>
                  <div className="total">
                    <span>Total débité</span>
                    <b>{formatXaf(numericAmount)}</b>
                  </div>
                </div>

                {confirmError && <ErrorState message={confirmError.message} onRetry={confirm} retryAfterMs={confirmError.retryAfterMs} />}

                {confirmation?.passkeyEnrolled ? (
                  <button className="biometric" disabled={submitting || insufficient} onClick={confirm} type="button">
                    <ScanLine />
                    {submitting ? "Autorisation…" : "Confirmer par biométrie"}
                  </button>
                ) : (
                  <>
                    <Field label="Code de confirmation" hint="Aucune passkey enrôlée : saisissez votre code d’accès, ou enrôlez une passkey depuis Sécurité.">
                      <input
                        className="otp"
                        inputMode="numeric"
                        maxLength={11}
                        value={code}
                        onChange={(event) => setCode(event.target.value.replace(/[^\d ]/g, ""))}
                        placeholder="••• ••• •••"
                      />
                    </Field>
                    <button className="biometric" disabled={submitting || insufficient || code.replace(/\D/g, "").length < 6} onClick={confirm} type="button">
                      <KeyRound />
                      {submitting ? "Validation…" : "Confirmer l’opération"}
                    </button>
                  </>
                )}
              </>
            )}

            {step < 2 && (
              <div className="form-actions">
                {step > 0 && (
                  <button className="secondary" onClick={() => setStep(step - 1)} type="button">
                    Retour
                  </button>
                )}
                <button
                  className="primary"
                  type="button"
                  disabled={
                    (step === 0 && (flow === "bill" ? !provider || reference.length < 4 : recipient.replace(/\D/g, "").length < 8)) ||
                    (step === 1 && (!numericAmount || insufficient))
                  }
                  onClick={() => setStep(step + 1)}
                >
                  Continuer <ChevronRight size={17} />
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}

type PublicKeyCredentialRequestOptionsJSON = Parameters<typeof startAuthentication>[0]["optionsJSON"];
