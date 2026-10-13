"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Bot, Clock3, FileText, FlaskConical, Hand, Inbox, Lock, MessageSquareText, RefreshCw, Send, ShieldCheck, Sparkles, UserRound } from "lucide-react";
import { api, formatDateTime, formatRelative } from "../../lib/api-client";
import { TICKET_CATEGORY_LABELS, TICKET_STATUSES } from "../../lib/schemas/support";
import { EmptyState, ErrorState, LoadingState } from "../StateViews";
import styles from "./RoleSpaces.module.css";

type Notify = (message: string) => void;
type Role = "CUSTOMER" | "AGENT" | "ADMIN";
type Scope = "default" | "mine" | "unassigned" | "all";
type Priority = "LOW" | "NORMAL" | "HIGH" | "URGENT";
type Visibility = "PUBLIC" | "INTERNAL";

type QueueItem = {
  reference: string;
  category: string;
  summary: string | null;
  status: string;
  priority: Priority;
  channel: string;
  customer: string;
  assignedTo: { id: string; name: string } | null;
  mine: boolean;
  createdAt: string;
  updatedAt: string;
  dueAt: string | null;
  overdue: boolean;
  ageHours: number;
};

type TicketMessage = { id: string; body: string; visibility: Visibility; authorRole: Role; authorName: string; mine?: boolean; createdAt: string };
type TicketEvent = { status: string; note: string | null; author: string; createdAt: string };
type Ticket = {
  reference: string;
  category: string;
  description: string;
  summary: string | null;
  status: string;
  priority: Priority;
  dueAt: string | null;
  channel: string;
  assignedTo: { id: string; name: string } | null;
  conversationId: string | null;
  createdAt: string;
  updatedAt: string;
  events: TicketEvent[];
  messages: TicketMessage[];
  simulated: boolean;
};
type CustomerCard = { displayName: string; phoneMasked: string; kycStatus: string | null; ticketCount: number; openTicketCount: number };
type Conversation = { available: boolean; reason?: string; messages?: { role: string; text: string; at: string | null }[] };
type Detail = { ticket: Ticket; customer: CustomerCard; conversation: Conversation };
type Draft = { text: string; sources: { title?: string; source_url?: string }[] };

const STATUS_LABELS: Record<string, string> = {
  OPEN: "Ouvert",
  IN_PROGRESS: "En cours",
  WAITING_CUSTOMER: "En attente du client",
  RESOLVED: "Résolu",
  CLOSED: "Clôturé",
};

const PRIORITY_LABELS: Record<Priority, string> = { LOW: "Basse", NORMAL: "Normale", HIGH: "Haute", URGENT: "Urgente" };

const KYC_LABELS: Record<string, string> = {
  DRAFT: "Brouillon",
  OCR_COMPLETE: "Pièce analysée",
  PENDING_REVIEW: "En cours de vérification",
  APPROVED: "Identité vérifiée",
  REJECTED: "Dossier refusé",
  ACTION_REQUIRED: "Complément demandé",
};

const SCOPES: { value: Scope; label: string; adminOnly?: boolean }[] = [
  { value: "default", label: "À traiter" },
  { value: "mine", label: "Mes dossiers" },
  { value: "unassigned", label: "Non attribués" },
  { value: "all", label: "Toute la file", adminOnly: true },
];

function categoryLabel(category: string) {
  return TICKET_CATEGORY_LABELS[category as keyof typeof TICKET_CATEGORY_LABELS] ?? category;
}

/**
 * Minimisation avant envoi au modèle : numéros de téléphone et longues suites
 * de chiffres (compteur, référence de compte) sont masqués. La demande garde
 * son sens sans exposer d'identifiant du client.
 */
function redactForAssistant(text: string): string {
  return text
    .replace(/(?:\+?241[\s.]?)?\b0[1-7](?:[\s.]?\d{2}){3}\b/g, "[numéro masqué]")
    .replace(/\d{8,}/g, "[référence masquée]")
    .slice(0, 600);
}

const TITLE_MAX = 90;

/**
 * Titre court du dossier : le résumé s'il est bref, sinon son début coupé au
 * dernier mot entier. Le texte complet reste lisible dans la carte « Résumé ».
 */
function ticketTitle(summary: string | null, category: string): { title: string; truncated: boolean } {
  const text = (summary ?? "").trim();
  if (!text) return { title: categoryLabel(category), truncated: false };
  if (text.length <= TITLE_MAX) return { title: text, truncated: false };
  const cut = text.slice(0, TITLE_MAX - 1);
  const space = cut.lastIndexOf(" ");
  return { title: `${(space > 40 ? cut.slice(0, space) : cut).trimEnd()}…`, truncated: true };
}

/**
 * Demande d'aide à la rédaction, jamais une consigne d'opération : la demande
 * du client est citée comme contexte, l'assistante ne rend qu'un texte.
 */
function draftPrompt(ticket: Ticket): string {
  const lastCustomer = [...ticket.messages].reverse().find((message) => message.authorRole === "CUSTOMER" && message.visibility === "PUBLIC");
  const parts = [
    `Aide à la rédaction pour un conseiller Moov Money. Rédigez une réponse écrite au client pour expliquer la suite donnée à sa demande (catégorie : ${categoryLabel(ticket.category)}), courtoise et au vouvoiement, en citant vos sources.`,
    "Il s’agit uniquement d’un brouillon de texte, relu par le conseiller avant envoi : n’effectuez et ne proposez d’effectuer aucune opération.",
    `Contexte, demande du client citée : « ${redactForAssistant(ticket.summary ? `${ticket.summary}. ${ticket.description}` : ticket.description)} »`,
  ];
  if (lastCustomer) parts.push(`Dernier message du client, cité : « ${redactForAssistant(lastCustomer.body).slice(0, 400)} »`);
  return parts.join("\n");
}

export default function AgentModule({ notify, role, userId }: { notify: Notify; role: Role; userId: string }) {
  const [scope, setScope] = useState<Scope>("default");
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [queueError, setQueueError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<string>();
  const [detail, setDetail] = useState<Detail>();
  const [detailError, setDetailError] = useState<string>();
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [body, setBody] = useState("");
  const [visibility, setVisibility] = useState<Visibility>("PUBLIC");
  const [draft, setDraft] = useState<Draft>();
  const [drafting, setDrafting] = useState(false);
  const [nextStatus, setNextStatus] = useState("");
  const [statusNote, setStatusNote] = useState("");
  const detailRef = useRef<HTMLElement>(null);
  /** Dossier affiché : une réponse arrivée pour un autre dossier est ignorée. */
  const selectedRef = useRef<string | undefined>(undefined);

  const loadQueue = useCallback(async (target: Scope) => {
    setLoading(true);
    const result = await api.get<{ items: QueueItem[] }>(`/api/agent/queue?scope=${target}`);
    if (result.ok) {
      setQueue(result.data.items ?? []);
      setQueueError(undefined);
    } else {
      setQueueError(result.error);
    }
    setLoading(false);
  }, []);

  const loadDetail = useCallback(async (reference: string) => {
    setDetailLoading(true);
    setDetailError(undefined);
    const result = await api.get<Detail>(`/api/agent/tickets/${encodeURIComponent(reference)}`);
    if (selectedRef.current !== reference) return;
    setDetailLoading(false);
    if (!result.ok) {
      setDetail(undefined);
      setDetailError(result.error);
      return;
    }
    setDetail(result.data);
    setNextStatus(result.data.ticket.status);
  }, []);

  useEffect(() => {
    void loadQueue(scope);
  }, [scope, loadQueue]);

  const open = (reference: string) => {
    selectedRef.current = reference;
    setSelected(reference);
    setDetail(undefined);
    setBody("");
    setDraft(undefined);
    setVisibility("PUBLIC");
    setStatusNote("");
    void loadDetail(reference);
    // Sur téléphone, la fiche s'affiche sous la file : on la ramène à l'écran.
    requestAnimationFrame(() => detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  const refreshBoth = async (reference: string) => {
    await Promise.all([loadQueue(scope), loadDetail(reference)]);
  };

  const claim = async (force = false) => {
    if (!detail) return;
    setBusy(true);
    const result = await api.post(`/api/agent/tickets/${encodeURIComponent(detail.ticket.reference)}/claim`, force ? { force: true } : {});
    setBusy(false);
    if (!result.ok) return notify(result.error);
    notify(`Dossier ${detail.ticket.reference} pris en charge.`);
    void refreshBoth(detail.ticket.reference);
  };

  const send = async () => {
    if (!detail || body.trim().length < 2) return;
    setBusy(true);
    const result = await api.post(`/api/agent/tickets/${encodeURIComponent(detail.ticket.reference)}/messages`, { body: body.trim(), visibility });
    setBusy(false);
    if (!result.ok) return notify(result.error);
    notify(visibility === "PUBLIC" ? "Réponse envoyée au client." : "Note interne enregistrée.");
    setBody("");
    setDraft(undefined);
    void refreshBoth(detail.ticket.reference);
  };

  const updateStatus = async () => {
    if (!detail || !nextStatus) return;
    setBusy(true);
    const result = await api.patch(`/api/agent/tickets/${encodeURIComponent(detail.ticket.reference)}`, {
      status: nextStatus,
      note: statusNote.trim() || `Statut passé à « ${STATUS_LABELS[nextStatus] ?? nextStatus} ».`,
    });
    setBusy(false);
    if (!result.ok) return notify(result.error);
    notify("Statut mis à jour.");
    setStatusNote("");
    void refreshBoth(detail.ticket.reference);
  };

  /**
   * Brouillon proposé par l'assistante : il arrive dans la zone de saisie, à
   * relire et adapter. Rien n'est envoyé au client sans clic sur « Envoyer ».
   */
  const suggest = async () => {
    if (!detail) return;
    setDrafting(true);
    const result = await api.post<{ message?: string; sources?: { title?: string; source_url?: string }[] }>("/api/chat", {
      message: draftPrompt(detail.ticket),
      language: "fr",
      includeAudio: false,
    });
    setDrafting(false);
    // Le conseiller a changé de dossier pendant la rédaction : le brouillon ne le concerne plus.
    if (selectedRef.current !== detail.ticket.reference) return;
    if (!result.ok) return notify(result.error);
    const text = (result.data.message || "").trim();
    if (!text) return notify("L’assistante n’a pas proposé de brouillon. Rédigez la réponse vous-même.");
    setDraft({ text, sources: result.data.sources ?? [] });
    setBody(text);
    setVisibility("PUBLIC");
  };

  const ticket = detail?.ticket;
  const assignedToOther = Boolean(ticket?.assignedTo && ticket.assignedTo.id !== userId);
  // Un conseiller consulte le dossier d'un collègue sans pouvoir y écrire ; l'administrateur garde la main.
  const readOnly = assignedToOther && role !== "ADMIN";
  const heading = ticket ? ticketTitle(ticket.summary, ticket.category) : undefined;
  const simulated = Boolean(ticket?.simulated);

  return (
    <div className="workflow">
      {simulated && (
        <div className="sandbox-badge" role="status">
          <FlaskConical size={15} aria-hidden />
          <span>
            <b>Mode démonstration</b> : les dossiers proviennent du jeu de démonstration et sont conservés jusqu’au prochain redémarrage du service.
          </span>
        </div>
      )}
      <div className="page-heading">
        <div>
          <p className="eyebrow">ESPACE CONSEILLER</p>
          <h2>Dossiers escaladés</h2>
        </div>
        <button type="button" className="secondary" onClick={() => void loadQueue(scope)} disabled={loading}>
          <RefreshCw size={16} /> Actualiser
        </button>
      </div>

      <div className={styles.agentLayout}>
        <section className={`glass ${styles.queue}`} aria-label="File des dossiers">
          <div className={styles.scopeTabs} role="group" aria-label="Filtrer la file">
            {SCOPES.filter((entry) => !entry.adminOnly || role === "ADMIN").map((entry) => (
              <button key={entry.value} type="button" aria-pressed={scope === entry.value} onClick={() => setScope(entry.value)}>
                {entry.label}
              </button>
            ))}
          </div>
          {loading ? (
            <LoadingState label="Chargement de la file…" />
          ) : queueError ? (
            <ErrorState message={queueError} onRetry={() => void loadQueue(scope)} />
          ) : queue.length === 0 ? (
            <EmptyState title="Aucun dossier à traiter" detail="Les demandes escaladées par l’assistante ou ouvertes depuis l’écran Assistance apparaîtront ici." />
          ) : (
            queue.map((item) => (
              <button key={item.reference} type="button" className={styles.queueItem} aria-current={selected === item.reference} onClick={() => open(item.reference)}>
                <span className={styles.queueHead}>
                  <b>{ticketTitle(item.summary, item.category).title}</b>
                  <span className={`${styles.priority} ${styles[`priority${item.priority}`] ?? ""}`}>{PRIORITY_LABELS[item.priority]}</span>
                </span>
                <span className={styles.queueMeta}>
                  <span>{item.reference}</span>
                  <span>{item.customer}</span>
                  <span>{STATUS_LABELS[item.status] ?? item.status}</span>
                </span>
                <span className={styles.queueMeta}>
                  <span>
                    <Clock3 size={12} aria-hidden /> ouvert {formatRelative(item.createdAt)}
                  </span>
                  {item.overdue ? <span className={styles.overdue}>échéance dépassée</span> : item.dueAt ? <span>échéance {formatDateTime(item.dueAt)}</span> : null}
                  <span>{item.mine ? "pris par vous" : item.assignedTo ? `pris par ${item.assignedTo.name}` : "non attribué"}</span>
                </span>
              </button>
            ))
          )}
        </section>

        <section ref={detailRef} className={`glass ${styles.detail}`} aria-label="Fiche du dossier" aria-busy={detailLoading}>
          {!selected ? (
            <EmptyState title="Sélectionnez un dossier" detail="La fiche du dossier, la conversation liée et la fiche client s’affichent ici." />
          ) : detailLoading && !detail ? (
            <LoadingState label="Ouverture du dossier…" />
          ) : detailError ? (
            <ErrorState message={detailError} onRetry={() => selected && void loadDetail(selected)} />
          ) : ticket && detail ? (
            <>
              <div className={styles.detailHead}>
                <div>
                  <p className="eyebrow">
                    DOSSIER {ticket.reference} · {categoryLabel(ticket.category).toUpperCase()}
                  </p>
                  <h2>{heading?.title}</h2>
                  <p className="muted">
                    {STATUS_LABELS[ticket.status] ?? ticket.status} · priorité {PRIORITY_LABELS[ticket.priority].toLowerCase()} · ouvert le {formatDateTime(ticket.createdAt)}
                    {ticket.dueAt ? ` · échéance ${formatDateTime(ticket.dueAt)}` : ""}
                  </p>
                </div>
                <div className={styles.actions}>
                  {!ticket.assignedTo && (
                    <button type="button" className="primary" disabled={busy} onClick={() => void claim()}>
                      <Hand size={16} /> Prendre en charge
                    </button>
                  )}
                  {assignedToOther && role === "ADMIN" && (
                    <button type="button" className="secondary" disabled={busy} onClick={() => void claim(true)}>
                      <Hand size={16} /> Me réattribuer le dossier
                    </button>
                  )}
                </div>
              </div>

              <div className={styles.cards}>
                <div className={styles.card}>
                  <h3>
                    <FileText size={13} aria-hidden /> Résumé de la demande
                  </h3>
                  {heading?.truncated && ticket.summary && <p>{ticket.summary}</p>}
                  <p style={{ whiteSpace: "pre-line" }}>{ticket.description}</p>
                  <small className="muted">
                    Canal : {ticket.channel === "assistant" ? "assistante virtuelle" : ticket.channel === "app" ? "écran Assistance" : ticket.channel}
                    {ticket.assignedTo ? ` · pris en charge par ${ticket.assignedTo.name}` : " · non attribué"}
                  </small>
                </div>
                <div className={styles.card}>
                  <h3>
                    <UserRound size={13} aria-hidden /> Fiche client
                  </h3>
                  <dl className={styles.facts}>
                    <dt>Nom</dt>
                    <dd>{detail.customer.displayName}</dd>
                    <dt>Numéro</dt>
                    <dd>{detail.customer.phoneMasked}</dd>
                    <dt>Identité</dt>
                    <dd>{detail.customer.kycStatus ? KYC_LABELS[detail.customer.kycStatus] ?? detail.customer.kycStatus : "Aucun dossier"}</dd>
                    <dt>Dossiers</dt>
                    <dd>
                      {detail.customer.ticketCount} au total, {detail.customer.openTicketCount} en cours
                    </dd>
                  </dl>
                  <small className="muted">
                    <ShieldCheck size={12} aria-hidden /> Consultation journalisée. Aucun code PIN ni solde détaillé n’est affiché.
                  </small>
                </div>
              </div>

              <div className={styles.card}>
                <h3>
                  <Bot size={13} aria-hidden /> Conversation avec l’assistante
                </h3>
                {detail.conversation.available && detail.conversation.messages?.length ? (
                  <div className={styles.thread}>
                    {detail.conversation.messages.map((message, index) => (
                      <div key={`${message.at}-${index}`} className={`${styles.message} ${message.role === "client" ? "" : styles.messageAssistant}`}>
                        <small>
                          {message.role === "client" ? "Client" : "Assistante virtuelle"}
                          {message.at ? ` · ${formatDateTime(message.at)}` : ""}
                        </small>
                        <p>{message.text}</p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="muted">{detail.conversation.reason ?? "Conversation vide."}</p>
                )}
              </div>

              <div className={styles.card}>
                <h3>
                  <MessageSquareText size={13} aria-hidden /> Échanges sur le dossier
                </h3>
                {ticket.messages.length === 0 && ticket.events.length === 0 ? (
                  <p className="muted">Aucun échange pour le moment.</p>
                ) : (
                  <div className={styles.thread}>
                    {ticket.events.map((event, index) => (
                      <div key={`event-${event.createdAt}-${index}`} className={styles.message}>
                        <small>
                          {STATUS_LABELS[event.status] ?? event.status} · {event.author} · {formatDateTime(event.createdAt)}
                        </small>
                        {event.note && <p>{event.note}</p>}
                      </div>
                    ))}
                    {ticket.messages.map((message) => (
                      <div
                        key={message.id}
                        className={`${styles.message} ${message.mine ? styles.messageMine : ""} ${message.visibility === "INTERNAL" ? styles.messageInternal : ""}`}
                      >
                        <small>
                          {message.visibility === "INTERNAL" ? (
                            <>
                              <Lock size={11} aria-hidden /> Note interne ·{" "}
                            </>
                          ) : null}
                          {message.authorRole === "CUSTOMER" ? `Client (${message.authorName})` : message.authorName} · {formatDateTime(message.createdAt)}
                        </small>
                        <p>{message.body}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {readOnly && (
                <p className="muted" role="status">
                  <Lock size={13} aria-hidden /> Ce dossier est pris en charge par {ticket.assignedTo?.name}. Vous pouvez le consulter, sans y répondre ni changer son statut.
                </p>
              )}

              {ticket.status !== "CLOSED" && !readOnly && (
                <div className={styles.composer}>
                  <div className={styles.composerRow}>
                    <div className={styles.visibility} role="group" aria-label="Destinataire du message">
                      <button type="button" aria-pressed={visibility === "PUBLIC"} onClick={() => setVisibility("PUBLIC")}>
                        Réponse au client
                      </button>
                      <button type="button" aria-pressed={visibility === "INTERNAL"} onClick={() => setVisibility("INTERNAL")}>
                        Note interne
                      </button>
                    </div>
                    <button type="button" className="secondary" disabled={drafting || busy} onClick={() => void suggest()}>
                      <Sparkles size={16} /> {drafting ? "Rédaction en cours…" : "Suggérer une réponse"}
                    </button>
                  </div>
                  {draft && (
                    <div className={styles.draftNote} role="status">
                      <b>Brouillon à relire avant envoi.</b> Proposé par l’assistante virtuelle à partir de la demande, sans données d’identification du client.
                      Vérifiez chaque information et adaptez le texte : rien n’est envoyé au client sans votre clic sur « Envoyer au client ».
                      {draft.sources.length > 0 && (
                        <ul className={styles.sources}>
                          {draft.sources.slice(0, 4).map((source, index) => (
                            <li key={`${source.title}-${index}`}>{source.title || source.source_url || "Source interne"}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                  <label className="field" style={{ margin: 0 }}>
                    <span>{visibility === "PUBLIC" ? "Réponse visible par le client" : "Note visible des conseillers et administrateurs uniquement"}</span>
                    <textarea
                      value={body}
                      maxLength={2000}
                      onChange={(event) => setBody(event.target.value)}
                      placeholder={visibility === "PUBLIC" ? "Bonjour, nous avons bien reçu votre demande…" : "Contexte utile pour l’équipe…"}
                    />
                  </label>
                  <div className={styles.composerRow}>
                    <small className="muted">Ne demandez jamais de code PIN ni de code de vérification au client.</small>
                    <button type="button" className="primary" disabled={busy || body.trim().length < 2} onClick={() => void send()}>
                      <Send size={16} /> {visibility === "PUBLIC" ? "Envoyer au client" : "Enregistrer la note"}
                    </button>
                  </div>
                </div>
              )}

              {!readOnly && (
              <div className={styles.statusRow}>
                <select value={nextStatus} onChange={(event) => setNextStatus(event.target.value)} aria-label="Nouveau statut du dossier">
                  {TICKET_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {STATUS_LABELS[status] ?? status}
                    </option>
                  ))}
                </select>
                <input
                  value={statusNote}
                  maxLength={1000}
                  onChange={(event) => setStatusNote(event.target.value)}
                  placeholder="Note visible dans le suivi du client (facultative)"
                  aria-label="Note du changement de statut"
                />
                <button type="button" className="secondary" disabled={busy || !nextStatus || nextStatus === ticket.status} onClick={() => void updateStatus()}>
                  Mettre à jour le statut
                </button>
              </div>
              )}
            </>
          ) : (
            <EmptyState title="Dossier indisponible" />
          )}
        </section>
      </div>
      {!loading && queue.length > 0 && (
        <p className="muted" style={{ marginTop: 14, fontSize: 13 }}>
          <Inbox size={13} aria-hidden /> {queue.length} dossier{queue.length > 1 ? "s" : ""} dans cette vue, du plus prioritaire au plus ancien.
        </p>
      )}
    </div>
  );
}
