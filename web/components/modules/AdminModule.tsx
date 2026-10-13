"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Gauge, Headphones, IdCard, RefreshCw, ScrollText, ShieldAlert, Ticket, UsersRound } from "lucide-react";
import { api, formatDateTime, formatRelative, formatXaf } from "../../lib/api-client";
import { TICKET_STATUSES } from "../../lib/schemas/support";
import { KYC_REVIEW_STATUSES } from "../../lib/schemas/identity";
import SandboxBadge from "../SandboxBadge";
import { EmptyState, ErrorState, LoadingState } from "../StateViews";
import styles from "./RoleSpaces.module.css";

type Notify = (message: string) => void;

type Overview = {
  metrics: {
    users: number;
    transactions: number;
    openTickets: number;
    kycPending: number;
    volume30d: number;
    generatedAt: string;
    assistantTurns?: number;
    escalateRate?: number;
    sourcedRate?: number;
    topEngines?: { engine: string; count: number }[];
  };
  tickets: { id: string; reference: string; category: string; status: string; customer: string; updatedAt: string; priority?: string; assignedTo?: string | null }[];
  kyc: { id: string; reference: string; documentType: string; confidence: number | null; customer: string; createdAt: string }[];
  audit: { id: string; action: string; resource: string; outcome: string; createdAt: string; hash: string; actor?: string | null }[];
  providers: Record<string, string>;
  sandbox: boolean;
  persisted: boolean;
};

type Role = "CUSTOMER" | "AGENT" | "ADMIN";
type UserEntry = { id: string; displayName: string; phoneMasked: string; role: Role; self: boolean; demo: boolean };

const ROLE_LABELS: Record<Role, string> = { CUSTOMER: "Client", AGENT: "Conseiller", ADMIN: "Administrateur" };

const STATUS_LABELS: Record<string, string> = {
  OPEN: "Ouvert",
  IN_PROGRESS: "En cours",
  WAITING_CUSTOMER: "En attente du client",
  RESOLVED: "Résolu",
  CLOSED: "Clôturé",
};

/** Libellés lisibles des actions du journal ; une action inconnue s'affiche telle quelle. */
const AUDIT_LABELS: Record<string, string> = {
  "auth.login": "Connexion",
  "ticket.create": "Réclamation ouverte",
  "ticket.view": "Dossier consulté",
  "ticket.claim": "Dossier pris en charge",
  "ticket.message": "Message sur un dossier",
  "ticket.status": "Statut de dossier modifié",
  "customer.view": "Fiche client consultée",
  "kyc.submit": "Dossier d’identité déposé",
  "kyc.review": "Dossier d’identité traité",
  "user.role": "Rôle modifié",
  "knowledge.sync": "Synchronisation du corpus",
};

const PROVIDER_LABELS: Record<string, string> = {
  money: "Moov Money",
  crm: "CRM",
  ticketing: "Ticketing",
  kyc: "Vérification d’identité",
  sms: "SMS",
  notifications: "Notifications",
};

export default function AdminModule({ notify, superAdmin = false }: { notify: Notify; superAdmin?: boolean }) {
  const [overview, setOverview] = useState<Overview>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [users, setUsers] = useState<UserEntry[]>([]);
  const [usersError, setUsersError] = useState<string>();

  const load = useCallback(async () => {
    const [result, people] = await Promise.all([api.get<Overview>("/api/admin/metrics"), api.get<{ items: UserEntry[] }>("/api/admin/users")]);
    if (result.ok) {
      setOverview(result.data);
      setError(undefined);
    } else {
      setError(result.error);
    }
    if (people.ok) {
      setUsers(people.data.items ?? []);
      setUsersError(undefined);
    } else {
      setUsersError(people.error);
    }
    setLoading(false);
  }, []);

  const changeRole = async (user: UserEntry, role: Role) => {
    if (role === user.role) return;
    setBusy(true);
    const result = await api.patch<UserEntry>("/api/admin/users", { userId: user.id, role });
    setBusy(false);
    if (!result.ok) return notify(result.error);
    notify(`${user.displayName} : rôle ${ROLE_LABELS[role].toLowerCase()} enregistré.`);
    void load();
  };

  useEffect(() => {
    void load();
  }, [load]);

  const updateTicket = async (ticketId: string, status: string) => {
    setBusy(true);
    const result = await api.patch(`/api/admin/tickets`, { ticketId, status, note: `Statut mis à jour depuis l’administration.` });
    setBusy(false);
    if (!result.ok) return notify(result.error);
    notify("Réclamation mise à jour.");
    void load();
  };

  const reviewKyc = async (applicationId: string, status: string) => {
    setBusy(true);
    const note = status === "APPROVED" ? "Pièces conformes, identité validée." : "Pièces non exploitables, merci de redéposer un dossier.";
    const result = await api.patch("/api/admin/kyc", { applicationId, status, note });
    setBusy(false);
    if (!result.ok) return notify(result.error);
    notify("Dossier traité.");
    void load();
  };

  const syncKnowledge = async () => {
    setBusy(true);
    const result = await api.post("/api/knowledge/sync", {});
    setBusy(false);
    notify(result.ok ? "Synchronisation du corpus lancée." : result.error);
  };

  if (loading) return <LoadingState label="Chargement du tableau de bord…" />;
  if (!overview) return <ErrorState message={error ?? "Administration indisponible."} onRetry={load} />;

  const { metrics } = overview;

  return (
    <div className="workflow admin">
      {overview.sandbox && <SandboxBadge detail={overview.persisted ? "données de démonstration persistées en base." : "aucune base configurée : métriques issues du jeu de démonstration."} />}
      <div className="page-heading">
        <div>
          <p className="eyebrow">TABLEAU DE BORD · {formatDateTime(metrics.generatedAt)}</p>
          <h2>Exploitation de Moov Assist</h2>
        </div>
        <button type="button" className="secondary" onClick={load} disabled={busy}>
          <RefreshCw size={16} /> Actualiser
        </button>
      </div>

      <div className={styles.adminLinks}>
        <Link href="/conseiller" className="secondary">
          <Headphones size={16} /> Espace conseiller
        </Link>
        {superAdmin && (
          <Link href="/superadmin" className="secondary">
            <Gauge size={16} /> Super administrateur
          </Link>
        )}
      </div>

      <div className="metric-grid">
        {(
          [
            ["Utilisateurs", metrics.users.toLocaleString("fr-FR")],
            ["Transactions", metrics.transactions.toLocaleString("fr-FR")],
            ["Volume 30 jours", formatXaf(metrics.volume30d)],
            ["Réclamations ouvertes", String(metrics.openTickets)],
            ["Dossiers à vérifier", String(metrics.kycPending)],
          ] as const
        ).map(([label, value]) => (
          <section className="glass" key={label}>
            <small>{label}</small>
            <strong>{value}</strong>
          </section>
        ))}
      </div>

      <section className="glass">
        <div className="section-title">
          <h3>
            <ScrollText size={17} /> Efficacité Ayem (POC)
          </h3>
          <span>tours · escalade · sources</span>
        </div>
        <div className="metric-grid" style={{ marginTop: 12 }}>
          {(
            [
              ["Tours assistant", (metrics.assistantTurns ?? 0).toLocaleString("fr-FR")],
              ["Taux d’escalade", `${Math.round((metrics.escalateRate ?? 0) * 100)} %`],
              ["Réponses sourcées", `${Math.round((metrics.sourcedRate ?? 0) * 100)} %`],
            ] as const
          ).map(([label, value]) => (
            <section className="glass" key={label}>
              <small>{label}</small>
              <strong>{value}</strong>
            </section>
          ))}
        </div>
        {(metrics.topEngines?.length ?? 0) > 0 && (
          <p style={{ marginTop: 12, color: "var(--muted)", fontSize: 13 }}>
            Moteurs les plus utilisés :{" "}
            {metrics.topEngines!.map((e) => `${e.engine} (${e.count})`).join(" · ")}
          </p>
        )}
      </section>

      <section className="glass">
        <div className="section-title">
          <h3>
            <Ticket size={17} /> File des réclamations
          </h3>
          <span>{overview.tickets.length} en cours</span>
        </div>
        {overview.tickets.length === 0 ? (
          <EmptyState title="Aucune réclamation en attente" />
        ) : (
          overview.tickets.map((ticket) => (
            <div className="row" key={ticket.id}>
              <div>
                <b>
                  {ticket.reference} · {ticket.customer}
                </b>
                <small>
                  {ticket.category} · mis à jour {formatRelative(ticket.updatedAt)}
                  {ticket.assignedTo ? ` · pris en charge par ${ticket.assignedTo}` : " · non attribué"}
                </small>
              </div>
              <select
                value={ticket.status}
                disabled={busy}
                onChange={(event) => updateTicket(ticket.id, event.target.value)}
                aria-label={`Statut de ${ticket.reference}`}
              >
                {TICKET_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {STATUS_LABELS[status] ?? status}
                  </option>
                ))}
              </select>
            </div>
          ))
        )}
      </section>

      <section className="glass">
        <div className="section-title">
          <h3>
            <IdCard size={17} /> Dossiers d’identité à vérifier
          </h3>
          <span>{overview.kyc.length} en attente</span>
        </div>
        {overview.kyc.length === 0 ? (
          <EmptyState title="Aucun dossier en attente" />
        ) : (
          overview.kyc.map((application) => (
            <div className="row" key={application.id}>
              <div>
                <b>
                  {application.reference} · {application.customer}
                </b>
                <small>
                  {application.documentType}
                  {application.confidence !== null ? ` · lisibilité ${Math.round(application.confidence * 100)} %` : ""} · déposé{" "}
                  {formatRelative(application.createdAt)}
                </small>
              </div>
              <div className="row-actions">
                {KYC_REVIEW_STATUSES.filter((status) => status !== "ACTION_REQUIRED").map((status) => (
                  <button
                    key={status}
                    type="button"
                    className={status === "APPROVED" ? "secondary" : "secondary danger"}
                    disabled={busy}
                    onClick={() => reviewKyc(application.id, status)}
                  >
                    {status === "APPROVED" ? "Valider" : "Refuser"}
                  </button>
                ))}
              </div>
            </div>
          ))
        )}
      </section>

      <section className="glass">
        <div className="section-title">
          <h3>
            <UsersRound size={17} /> Utilisateurs et rôles
          </h3>
          <span>chaque changement est journalisé</span>
        </div>
        {usersError ? (
          <ErrorState message={usersError} onRetry={load} />
        ) : users.length === 0 ? (
          <EmptyState title="Aucun utilisateur" />
        ) : (
          users.map((user) => (
            <div className={styles.userRow} key={user.id}>
              <div>
                <b>
                  {user.displayName}
                  {user.self ? " (vous)" : ""}
                </b>
                <small>
                  {user.phoneMasked}
                  {user.demo ? " · compte de démonstration" : ""}
                </small>
              </div>
              <select
                value={user.role}
                disabled={busy}
                aria-label={`Rôle de ${user.displayName}`}
                onChange={(event) => void changeRole(user, event.target.value as Role)}
              >
                {(Object.keys(ROLE_LABELS) as Role[]).map((role) => (
                  <option key={role} value={role} disabled={user.self && role !== "ADMIN"}>
                    {ROLE_LABELS[role]}
                  </option>
                ))}
              </select>
            </div>
          ))
        )}
      </section>

      <div className="admin-grid">
        <section className="glass">
          <div className="section-title">
            <h3>
              <ShieldAlert size={17} /> Fournisseurs de domaine
            </h3>
          </div>
          {Object.entries(overview.providers).map(([domain, mode]) => (
            <div className="row" key={domain}>
              <div>
                <b>{PROVIDER_LABELS[domain] ?? domain}</b>
                <small>{mode === "live" ? "API Moov Gabon branchée" : mode === "sandbox" ? "Mode démonstration" : "Non provisionné"}</small>
              </div>
              <span className={`pill ${mode === "live" ? "good" : mode === "disabled" ? "warning" : ""}`}>{mode}</span>
            </div>
          ))}
          <button type="button" className="secondary" onClick={syncKnowledge} disabled={busy}>
            <RefreshCw size={16} /> Synchroniser le corpus de connaissances
          </button>
        </section>

        <section className="glass">
          <div className="section-title">
            <h3>
              <ScrollText size={17} /> Journal d’audit
            </h3>
            <span>chaîne de hachage</span>
          </div>
          {overview.audit.length === 0 ? (
            <EmptyState title="Aucun événement enregistré" detail="Le journal se remplit dès qu’une opération est effectuée." />
          ) : (
            overview.audit.map((event) => (
              <div className="row" key={event.id}>
                <div>
                  <b>{AUDIT_LABELS[event.action] ?? event.action}</b>
                  <small>
                    {event.actor ? `${event.actor} · ` : ""}
                    {formatDateTime(event.createdAt)} · {event.hash}…
                  </small>
                </div>
                <span className={`pill ${event.outcome === "success" ? "good" : "warning"}`}>
                  {event.outcome === "success" ? <CheckCircle2 size={13} /> : null} {event.outcome}
                </span>
              </div>
            ))
          )}
        </section>
      </div>
    </div>
  );
}
