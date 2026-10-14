"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Bot, Check, ChevronRight, CircleHelp, Clock3, CreditCard, Headphones, LockKeyhole, MessageSquareText, RefreshCw, Search, Send, ShieldCheck, UserCheck } from "lucide-react";
import { api, formatDateTime, formatRelative } from "../../lib/api-client";
import { DIAGNOSTIC_KINDS, TICKET_CATEGORIES, TICKET_CATEGORY_LABELS } from "../../lib/schemas/support";
import SandboxBadge from "../SandboxBadge";
import { EmptyState, ErrorState, LoadingState } from "../StateViews";
import styles from "./RoleSpaces.module.css";
import { FIRST_RESPONSE_HOURS } from "../../lib/server/ticket-policy";

type Notify = (message: string) => void;
type View = "home" | "ticket" | "list" | "detail" | "diagnostic";

type TicketEvent = { status: string; note: string | null; author: string; createdAt: string };
type TicketMessage = { id: string; body: string; authorRole: string; authorName: string; createdAt: string };
type Ticket = {
  reference: string;
  category: string;
  description: string;
  summary: string | null;
  status: string;
  assignedTeam: string;
  createdAt: string;
  updatedAt: string;
  events: TicketEvent[];
  /** Échanges publics avec le service client (les notes internes ne sont jamais renvoyées). */
  messages?: TicketMessage[];
  simulated: boolean;
};

type Diagnostic = {
  kind: string;
  status: string;
  checks: { label: string; status: string }[];
  recommendation: string;
  requiresAgent: boolean;
  simulated: boolean;
};

const STATUS_LABELS: Record<string, string> = {
  OPEN: "Ouverte",
  IN_PROGRESS: "En cours",
  WAITING_CUSTOMER: "En attente de vous",
  RESOLVED: "Résolue",
  CLOSED: "Clôturée",
};

const STATUS_TONE: Record<string, string> = {
  OPEN: "pill",
  IN_PROGRESS: "pill warning",
  WAITING_CUSTOMER: "pill warning",
  RESOLVED: "pill good",
  CLOSED: "pill",
};

const DIAGNOSTIC_LABELS: Record<string, string> = {
  PIN_LOCKED: "PIN ou compte bloqué",
  SIM_ISSUE: "Problème de carte SIM",
  TRANSFER_PENDING: "Transfert en attente",
  BALANCE_MISMATCH: "Solde incohérent",
};

const FAQ = [
  ["Comment réinitialiser mon code PIN ?", "Lancez le diagnostic « PIN ou compte bloqué ». S’il confirme le verrouillage, une réclamation est ouverte et un conseiller valide la réinitialisation."],
  ["Pourquoi mon transfert est-il en attente ?", "Un transfert reste en attente tant que la confirmation opérateur n’est pas reçue. Ne relancez pas un second transfert : suivez la réclamation."],
  ["Comment augmenter mon plafond ?", "Vos plafonds sont relevés automatiquement une fois votre identité vérifiée depuis l’écran Identité."],
  ["Comment annuler une transaction ?", "Une opération confirmée ne peut pas être annulée depuis l’application. Ouvrez une réclamation de catégorie « Transfert ou paiement »."],
];

export default function SupportModule({ notify }: { notify: Notify }) {
  const [view, setView] = useState<View>("home");
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [selected, setSelected] = useState<Ticket>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  const [category, setCategory] = useState<string>("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [diagnostic, setDiagnostic] = useState<Diagnostic>();
  const [faqSearch, setFaqSearch] = useState("");
  const [lookupReference, setLookupReference] = useState("");
  const [lookupError, setLookupError] = useState<string>();
  const [lookingUp, setLookingUp] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [ticketError, setTicketError] = useState<{ message: string; retryAfterMs?: number }>();
  const [reply, setReply] = useState("");
  const [replying, setReplying] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await api.get<{ items: Ticket[] }>("/api/tickets");
    if (result.ok) {
      setTickets(result.data.items ?? []);
      setError(undefined);
    } else {
      setError(result.error);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /**
   * Entrée « Parler à un conseiller » de la navigation : `/support?conseiller=1`
   * ouvre la demande de mise en relation, y compris quand l'écran Assistance
   * est déjà affiché. Le paramètre est retiré une fois lu, pour qu'un nouveau
   * clic rouvre la demande. `useSearchParams` impose la frontière Suspense
   * posée autour de ce module dans `MoovApp`.
   */
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const advisorRequested = searchParams.get("conseiller") === "1";
  useEffect(() => {
    if (!advisorRequested) return;
    setCategory("autre");
    setDescription("Je souhaite être mis en relation avec un conseiller Moov Money.");
    setView("ticket");
    router.replace(pathname || "/support", { scroll: false });
  }, [advisorRequested, pathname, router]);

  useEffect(() => {
    if (view === "ticket") setTicketError(undefined);
  }, [view]);

  const runDiagnostic = async (kind: string) => {
    setSubmitting(true);
    setDiagnostic(undefined);
    const result = await api.post<Diagnostic>("/api/diagnostics", { kind });
    setSubmitting(false);
    if (!result.ok) return notify(result.error);
    setDiagnostic(result.data);
  };

  const createTicket = async () => {
    setSubmitting(true);
    setTicketError(undefined);
    const result = await api.post<Ticket>("/api/tickets", { category, description, summary: description.slice(0, 120) });
    setSubmitting(false);
    if (!result.ok) {
      if (result.retryable) setTicketError({ message: result.error, retryAfterMs: result.retryAfterMs });
      else notify(result.error);
      return;
    }
    notify(`Réclamation ${result.data.reference} enregistrée.`);
    setDescription("");
    setCategory("");
    setSelected(result.data);
    setView("detail");
    void load();
  };

  const openTicket = async (reference: string) => {
    const result = await api.get<Ticket>(`/api/tickets/${encodeURIComponent(reference)}`);
    if (!result.ok) return notify(result.error);
    setSelected(result.data);
    setView("detail");
  };

  const lookupTicket = async () => {
    const reference = lookupReference.trim();
    if (!reference) return;
    setLookingUp(true);
    setLookupError(undefined);
    const result = await api.get<Ticket>(`/api/tickets/${encodeURIComponent(reference)}`);
    setLookingUp(false);
    if (!result.ok) return setLookupError(result.error || "Réclamation introuvable.");
    setLookupReference("");
    setSelected(result.data);
    setView("detail");
  };

  const sendReply = async () => {
    if (!selected || reply.trim().length < 2) return;
    setReplying(true);
    const result = await api.post<Ticket>(`/api/tickets/${encodeURIComponent(selected.reference)}/messages`, { body: reply.trim() });
    setReplying(false);
    if (!result.ok) return notify(result.error);
    notify("Votre réponse a été transmise au conseiller.");
    setReply("");
    setSelected(result.data);
    void load();
  };

  const refreshTicket = async () => {
    if (!selected) return;
    setRefreshing(true);
    const result = await api.get<Ticket>(`/api/tickets/${encodeURIComponent(selected.reference)}`);
    setRefreshing(false);
    if (!result.ok) return notify(result.error);
    setSelected(result.data);
    void load();
  };

  if (loading) return <LoadingState label="Chargement de vos demandes…" />;

  const simulated = tickets.some((ticket) => ticket.simulated);
  const openCount = tickets.filter((ticket) => !["RESOLVED", "CLOSED"].includes(ticket.status)).length;
  const faqQuery = faqSearch.trim().toLowerCase();
  const filteredFaq = faqQuery
    ? FAQ.filter(([question, answer]) => question.toLowerCase().includes(faqQuery) || answer.toLowerCase().includes(faqQuery))
    : FAQ;

  if (view === "diagnostic") {
    return (
      <div className="workflow">
        <button className="back" onClick={() => { setView("home"); setDiagnostic(undefined); }} type="button">
          <ArrowLeft /> Centre d’aide
        </button>
        <div className="workflow-grid">
          <section className="glass form-card">
            <p className="eyebrow">DIAGNOSTIC DE COMPTE</p>
            <h2>Quel problème rencontrez-vous ?</h2>
            <div className="action-grid">
              {DIAGNOSTIC_KINDS.map((kind) => (
                <button key={kind} type="button" disabled={submitting} onClick={() => runDiagnostic(kind)}>
                  <ShieldCheck />
                  <div>
                    <b>{DIAGNOSTIC_LABELS[kind]}</b>
                    <small>Lancer les contrôles sécurisés</small>
                  </div>
                  <ChevronRight />
                </button>
              ))}
            </div>
          </section>
          <aside className="glass help-panel">
            {submitting ? (
              <>
                <Clock3 />
                <h3>Contrôles en cours…</h3>
                <p>Moov Assist interroge les services autorisés sans jamais demander votre code PIN.</p>
              </>
            ) : diagnostic ? (
              <>
                <span className="success">
                  <Check />
                </span>
                <h3>Diagnostic terminé</h3>
                {diagnostic.simulated && <SandboxBadge detail="contrôles simulés, aucun service partenaire réel n’a été interrogé." />}
                <div className="check-list">
                  {diagnostic.checks.map((check) => (
                    <span key={check.label}>
                      {check.status === "passed" ? <Check /> : <Clock3 />} {check.label}
                    </span>
                  ))}
                </div>
                <p>{diagnostic.recommendation}</p>
                {diagnostic.requiresAgent && (
                  <button
                    className="primary full"
                    type="button"
                    onClick={() => {
                      setCategory(diagnostic.kind === "PIN_LOCKED" ? "pin" : diagnostic.kind === "SIM_ISSUE" ? "sim" : "transfert");
                      setDescription(`Diagnostic ${DIAGNOSTIC_LABELS[diagnostic.kind]} : ${diagnostic.recommendation}`);
                      setView("ticket");
                    }}
                  >
                    <Headphones /> Transmettre à un conseiller
                  </button>
                )}
              </>
            ) : (
              <>
                <ShieldCheck />
                <h3>Aucun secret demandé</h3>
                <p>Ne saisissez jamais votre code PIN ni un code de vérification dans un diagnostic ou une réclamation.</p>
              </>
            )}
          </aside>
        </div>
      </div>
    );
  }

  if (view === "ticket") {
    return (
      <div className="workflow">
        <button className="back" onClick={() => setView("home")} type="button">
          <ArrowLeft /> Centre d’aide
        </button>
        <div className="workflow-grid">
          <section className="glass form-card">
            <p className="eyebrow">NOUVELLE RÉCLAMATION</p>
            <h2>Expliquez-nous le problème</h2>
            <label className="field">
              <span>Catégorie</span>
              <select value={category} onChange={(event) => setCategory(event.target.value)}>
                <option value="">Sélectionner</option>
                {TICKET_CATEGORIES.map((entry) => (
                  <option key={entry} value={entry}>
                    {TICKET_CATEGORY_LABELS[entry]}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Description</span>
              <textarea
                rows={5}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Décrivez les faits, la date et le montant concerné…"
              />
              <small>{description.length} / 15 caractères minimum</small>
            </label>
            {ticketError && <ErrorState message={ticketError.message} onRetry={createTicket} retryAfterMs={ticketError.retryAfterMs} />}
            <button className="primary full" type="button" disabled={!category || description.trim().length < 15 || submitting} onClick={createTicket}>
              <Send size={17} />
              {submitting ? "Transmission…" : "Envoyer la réclamation"}
            </button>
          </section>
          <aside className="glass help-panel">
            <ShieldCheck />
            <h3>Vos informations sont protégées</h3>
            <p>Ne communiquez jamais votre code PIN ou un code de vérification dans votre réclamation.</p>
            <span>Engagement de service</span>
            <strong>Première réponse sous {FIRST_RESPONSE_HOURS} heures</strong>
          </aside>
        </div>
      </div>
    );
  }

  if (view === "detail" && selected) {
    return (
      <div className="workflow">
        <button className="back" onClick={() => setView("list")} type="button">
          <ArrowLeft /> Mes demandes
        </button>
        <section className="glass ticket-detail">
          <div className="section-title">
            <div>
              <p className="eyebrow">RÉCLAMATION {selected.reference}</p>
              <h2>{TICKET_CATEGORY_LABELS[selected.category as keyof typeof TICKET_CATEGORY_LABELS] ?? selected.category}</h2>
            </div>
            <div className="ticket-detail-actions">
              <span className={STATUS_TONE[selected.status] ?? "pill"}>{STATUS_LABELS[selected.status] ?? selected.status}</span>
              <button className="secondary" type="button" disabled={refreshing} onClick={refreshTicket} aria-label="Actualiser le statut de la réclamation">
                <RefreshCw size={15} className={refreshing ? "spin" : undefined} /> {refreshing ? "Actualisation…" : "Actualiser"}
              </button>
            </div>
          </div>
          {selected.simulated && <SandboxBadge detail="cette réclamation est enregistrée dans l’environnement de démonstration." />}
          <p className="ticket-description">{selected.description}</p>
          <div className="timeline">
            {selected.events.map((event, index) => (
              <div className={index < selected.events.length - 1 ? "complete" : ""} key={`${event.createdAt}-${index}`}>
                <i>{index < selected.events.length - 1 ? <Check /> : <Clock3 />}</i>
                <div>
                  <b>{STATUS_LABELS[event.status] ?? event.status}</b>
                  <small>
                    {event.note} · {formatDateTime(event.createdAt)} · {event.author}
                  </small>
                </div>
              </div>
            ))}
          </div>
          <p className="ticket-team">
            <UserCheck size={16} /> Prise en charge par {selected.assignedTeam}
          </p>
          <div className="section-title" style={{ marginTop: 22 }}>
            <h3>
              <MessageSquareText size={17} /> Échanges avec le service client
            </h3>
          </div>
          {(selected.messages ?? []).length === 0 ? (
            <p className="muted">Aucun message pour le moment. Les réponses de votre conseiller s’afficheront ici.</p>
          ) : (
            <div className={styles.thread} aria-live="polite">
              {(selected.messages ?? []).map((message) => (
                <div key={message.id} className={`${styles.message} ${message.authorRole === "CUSTOMER" ? styles.messageMine : ""}`}>
                  <small>
                    {message.authorRole === "CUSTOMER" ? "Vous" : message.authorName} · {formatDateTime(message.createdAt)}
                  </small>
                  <p>{message.body}</p>
                </div>
              ))}
            </div>
          )}
          {selected.status !== "CLOSED" && (
            <div className={styles.composer} style={{ marginTop: 14 }}>
              <label className="field" style={{ margin: 0 }}>
                <span>Répondre au conseiller</span>
                <textarea
                  value={reply}
                  maxLength={2000}
                  onChange={(event) => setReply(event.target.value)}
                  placeholder="Précisez votre demande ou répondez à la question posée…"
                />
              </label>
              <div className={styles.composerRow}>
                <small className="muted">Ne communiquez jamais votre code PIN ni un code de vérification.</small>
                <button className="primary" type="button" disabled={replying || reply.trim().length < 2} onClick={() => void sendReply()}>
                  <Send size={16} /> {replying ? "Envoi…" : "Envoyer"}
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    );
  }

  if (view === "list") {
    return (
      <div className="workflow">
        <button className="back" onClick={() => setView("home")} type="button">
          <ArrowLeft /> Centre d’aide
        </button>
        {simulated && <SandboxBadge detail="les réclamations sont enregistrées dans l’environnement de démonstration." />}
        <section className="glass ticket-lookup">
          <div className="section-title">
            <h3>Retrouver une réclamation</h3>
          </div>
          <form
            className="searchbox"
            onSubmit={(event) => {
              event.preventDefault();
              void lookupTicket();
            }}
          >
            <Search />
            <input
              placeholder="Référence de la réclamation (ex. MV-2026-10482)"
              value={lookupReference}
              onChange={(event) => setLookupReference(event.target.value)}
              aria-label="Référence de la réclamation à retrouver"
            />
            <button className="primary" type="submit" disabled={!lookupReference.trim() || lookingUp}>
              {lookingUp ? "Recherche…" : "Rechercher"}
            </button>
          </form>
          {lookupError && <ErrorState message={lookupError} onRetry={lookupTicket} />}
        </section>
        {tickets.length === 0 ? (
          <EmptyState
            title="Aucune réclamation en cours"
            detail="Ouvrez une demande depuis le centre d’aide si vous rencontrez un problème."
            action={
              <button className="primary" type="button" onClick={() => setView("ticket")}>
                Créer une réclamation
              </button>
            }
          />
        ) : (
          <section className="glass">
            <div className="section-title">
              <h3>Mes demandes</h3>
              <span>{tickets.length} au total</span>
            </div>
            {tickets.map((ticket) => (
              <button className="row row-button" key={ticket.reference} type="button" onClick={() => openTicket(ticket.reference)}>
                <div>
                  <b>{ticket.summary || TICKET_CATEGORY_LABELS[ticket.category as keyof typeof TICKET_CATEGORY_LABELS] || ticket.category}</b>
                  <small>
                    {ticket.reference} · {formatRelative(ticket.updatedAt)}
                  </small>
                </div>
                <span className={STATUS_TONE[ticket.status] ?? "pill"}>{STATUS_LABELS[ticket.status] ?? ticket.status}</span>
              </button>
            ))}
          </section>
        )}
      </div>
    );
  }

  return (
    <div className="workflow">
      {simulated && <SandboxBadge detail="les réclamations sont enregistrées dans l’environnement de démonstration." />}
      {error && <ErrorState message={error} onRetry={load} />}
      <div className="support-hero">
        <div>
          <p className="eyebrow">ASSISTANCE MOOV MONEY</p>
          <h2>Comment pouvons-nous vous aider ?</h2>
          <div className="searchbox">
            <CircleHelp />
            <input
              placeholder="Rechercher une réponse…"
              value={faqSearch}
              onChange={(event) => setFaqSearch(event.target.value)}
              aria-label="Rechercher dans les questions fréquentes"
            />
          </div>
        </div>
        <Bot size={76} />
      </div>
      <div className="action-grid">
        <button type="button" onClick={() => setView("diagnostic")}>
          <LockKeyhole />
          <div>
            <b>PIN ou compte bloqué</b>
            <small>Lancer un diagnostic guidé</small>
          </div>
          <ChevronRight />
        </button>
        <button type="button" onClick={() => setView("ticket")}>
          <CreditCard />
          <div>
            <b>Transaction problématique</b>
            <small>Créer une réclamation</small>
          </div>
          <ChevronRight />
        </button>
        <button type="button" onClick={() => setView("list")}>
          <MessageSquareText />
          <div>
            <b>Suivre mes demandes</b>
            <small>{openCount > 0 ? `${openCount} demande${openCount > 1 ? "s" : ""} en cours` : "Consulter l’historique"}</small>
          </div>
          <ChevronRight />
        </button>
        <button
          type="button"
          onClick={() => {
            setCategory("autre");
            setDescription("Je souhaite être mis en relation avec un conseiller Moov Money.");
            setView("ticket");
          }}
        >
          <Headphones />
          <div>
            <b>Conseiller humain</b>
            <small>Demander une assistance</small>
          </div>
          <ChevronRight />
        </button>
      </div>
      <section className="glass faq">
        <div className="section-title">
          <h3>Questions fréquentes</h3>
        </div>
        {filteredFaq.length === 0 ? (
          <p className="muted">Aucune réponse ne correspond à « {faqSearch.trim()} ». Essayez « Conseiller humain » ci-dessus.</p>
        ) : (
          filteredFaq.map(([question, answer]) => (
            <details key={question}>
              <summary>
                {question}
                <ChevronRight />
              </summary>
              <p>{answer}</p>
            </details>
          ))
        )}
      </section>
    </div>
  );
}
