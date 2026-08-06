"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Bell, BellOff, Check, ChevronRight, Gift, Headphones, IdCard, Send, ShieldCheck } from "lucide-react";
import { api, formatRelative } from "../../lib/api-client";
import { pushStatus, subscribeToPush, unsubscribeFromPush, type PushStatus } from "../../lib/push-client";
import SandboxBadge from "../SandboxBadge";
import { EmptyState, ErrorState, LoadingState } from "../StateViews";

type Notify = (message: string) => void;

type Item = {
  id: string;
  type: string;
  title: string;
  body: string;
  link?: string;
  severity: string;
  readAt: string | null;
  createdAt: string;
};

const FILTERS = [
  ["all", "Toutes"],
  ["transaction", "Transactions"],
  ["security", "Sécurité"],
  ["ticket", "Assistance"],
  ["kyc", "Identité"],
  ["offer", "Offres"],
] as const;

const ICONS: Record<string, typeof Bell> = {
  transaction: Send,
  security: ShieldCheck,
  ticket: Headphones,
  kyc: IdCard,
  offer: Gift,
};

export default function NotificationsModule({ notify, onUnreadChange }: { notify: Notify; onUnreadChange?: (count: number) => void }) {
  const [items, setItems] = useState<Item[]>([]);
  const [filter, setFilter] = useState<string>("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [push, setPush] = useState<PushStatus>();
  const [pushBusy, setPushBusy] = useState(false);

  const load = useCallback(async () => {
    const result = await api.get<{ items: Item[]; unread: number }>("/api/notifications");
    if (result.ok) {
      setItems(result.data.items ?? []);
      setError(undefined);
      onUnreadChange?.(result.data.unread ?? 0);
    } else {
      setError(result.error);
    }
    setLoading(false);
  }, [onUnreadChange]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 30_000);
    return () => window.clearInterval(timer);
  }, [load]);

  useEffect(() => {
    void pushStatus().then(setPush);
  }, []);

  const markAllRead = async () => {
    const result = await api.patch<{ updated: number }>("/api/notifications", {});
    if (!result.ok) return notify(result.error);
    notify("Toutes les notifications sont marquées comme lues.");
    void load();
  };

  const togglePush = async () => {
    setPushBusy(true);
    const failure = push?.subscribed ? await unsubscribeFromPush() : await subscribeToPush();
    setPush(await pushStatus());
    setPushBusy(false);
    notify(failure ?? (push?.subscribed ? "Notifications push désactivées." : "Notifications push activées."));
  };

  if (loading) return <LoadingState label="Chargement de vos notifications…" />;

  const visible = items.filter((item) => filter === "all" || item.type === filter);
  const unread = items.filter((item) => !item.readAt).length;

  return (
    <div className="workflow">
      <SandboxBadge detail="les notifications proviennent des événements réels du socle (paiement, ticket, identité, offre)." />
      <div className="page-heading">
        <div>
          <p className="eyebrow">CENTRE DE NOTIFICATIONS</p>
          <h2>{unread > 0 ? `${unread} notification${unread > 1 ? "s" : ""} non lue${unread > 1 ? "s" : ""}` : "Vous êtes à jour."}</h2>
        </div>
        <button className="secondary" type="button" onClick={markAllRead} disabled={unread === 0}>
          <Check /> Tout marquer comme lu
        </button>
      </div>

      {push?.supported && push.configured && (
        <section className="glass push-card">
          <span className="push-icon" aria-hidden="true">
            {push.subscribed ? <Bell /> : <BellOff />}
          </span>
          <div>
            <b>{push.subscribed ? "Notifications push activées" : "Recevoir les alertes sur cet appareil"}</b>
            <p>
              {push.permission === "denied"
                ? "Les notifications sont bloquées pour ce site. Réautorisez-les dans les réglages du navigateur."
                : "Transferts, réclamations, dossiers d’identité et offres, même quand Moov Assist est fermé."}
            </p>
          </div>
          <button
            type="button"
            className={push.subscribed ? "secondary" : "primary"}
            onClick={togglePush}
            disabled={pushBusy || push.permission === "denied"}
          >
            {pushBusy ? "…" : push.subscribed ? "Désactiver" : "Activer"}
          </button>
        </section>
      )}

      <div className="filterbar">
        {FILTERS.map(([value, label]) => (
          <button key={value} type="button" className={filter === value ? "active" : ""} onClick={() => setFilter(value)}>
            {label}
          </button>
        ))}
      </div>

      {error && <ErrorState message={error} onRetry={load} />}

      {visible.length === 0 ? (
        <EmptyState title="Aucune notification" detail="Vos opérations et demandes apparaîtront ici." />
      ) : (
        <section className="glass notification-list">
          {visible.map((item) => {
            const Icon = ICONS[item.type] ?? Bell;
            const content = (
              <>
                <span className={`notification-icon ${item.severity}`}>
                  <Icon />
                </span>
                <div>
                  <b>{item.title}</b>
                  <p>{item.body}</p>
                  <small>{formatRelative(item.createdAt)}</small>
                </div>
                <ChevronRight />
                {!item.readAt && <i />}
              </>
            );
            return item.link ? (
              <Link key={item.id} href={item.link} className={item.readAt ? "" : "unread"}>
                {content}
              </Link>
            ) : (
              <button key={item.id} type="button" className={item.readAt ? "" : "unread"}>
                {content}
              </button>
            );
          })}
        </section>
      )}
    </div>
  );
}
