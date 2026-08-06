"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Bell, ChartNoAxesCombined, ChevronRight, IdCard, Send, Sparkles, WalletCards } from "lucide-react";
import { api, formatRelative, formatXaf } from "../../lib/api-client";
import SandboxBadge from "../SandboxBadge";
import { LoadingState } from "../StateViews";

type Balance = { available: number; currency: string; updatedAt: string; simulated?: boolean };
type Movement = { id: string; label: string; amount: number; direction: "DEBIT" | "CREDIT"; createdAt: string };
type Insights = { monthlySpend: number; projectedSavings: number; score: number; simulated: boolean };

export default function HomeModule({ displayName, onUnreadChange }: { displayName: string; onUnreadChange?: (count: number) => void }) {
  const [balance, setBalance] = useState<Balance>();
  const [movements, setMovements] = useState<Movement[]>([]);
  const [insights, setInsights] = useState<Insights>();
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const [balanceResult, movementsResult, insightsResult, notificationsResult] = await Promise.all([
      api.get<Balance>("/api/moov-money/balance"),
      api.get<{ items: Movement[] }>("/api/moov-money/transactions"),
      api.get<Insights>("/api/financial-insights"),
      api.get<{ unread: number }>("/api/notifications"),
    ]);
    if (balanceResult.ok) setBalance(balanceResult.data);
    if (movementsResult.ok) setMovements(movementsResult.data.items ?? []);
    if (insightsResult.ok) setInsights(insightsResult.data);
    if (notificationsResult.ok) {
      setUnread(notificationsResult.data.unread ?? 0);
      onUnreadChange?.(notificationsResult.data.unread ?? 0);
    }
    setLoading(false);
  }, [onUnreadChange]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) return <LoadingState label="Chargement de votre espace…" />;

  return (
    <>
      {balance?.simulated && <SandboxBadge />}
      <div className="hero moov-hero">
        <div>
          <p className="eyebrow">BONJOUR {displayName.split(" ")[0].toUpperCase()}</p>
          <h2>Parlez à Ahyème</h2>
          <p>
            Ahyème, l’assistante virtuelle de Gabon Telecom — Moov Africa. Vocal par défaut, texte en option. Forfaits, Moov Money,
            assistance 222 — Fang, Punu, Bakota &amp; Myènè bientôt.
          </p>
          <Link className="primary" href="/assistant">
            <Sparkles size={18} /> Parler à Ahyème
          </Link>
        </div>
        <div className="balance">
          <small>SOLDE MOOV MONEY</small>
          <strong>{balance ? formatXaf(balance.available) : "—"}</strong>
          <span>Mis à jour {formatRelative(balance?.updatedAt)}</span>
        </div>
      </div>

      <div className="quick-grid">
        <Link href="/payments">
          <span>
            <Send size={18} />
          </span>
          Envoyer
        </Link>
        <Link href="/payments">
          <span>
            <WalletCards size={18} />
          </span>
          Payer
        </Link>
        <Link href="/kyc">
          <span>
            <IdCard size={18} />
          </span>
          Identité
        </Link>
        <Link href="/notifications">
          <span>
            <Bell size={18} />
          </span>
          Alertes{unread > 0 ? ` (${unread})` : ""}
        </Link>
      </div>

      <div className="dashboard-grid">
        <section className="glass">
          <div className="section-title">
            <h3>Activité récente</h3>
            <Link href="/payments">
              Tout voir <ChevronRight size={15} />
            </Link>
          </div>
          {movements.length === 0 ? (
            <p className="muted">Aucune opération enregistrée sur votre portefeuille.</p>
          ) : (
            movements.slice(0, 4).map((movement) => (
              <div className="row" key={movement.id}>
                <div>
                  <b>{movement.label}</b>
                  <small>{formatRelative(movement.createdAt)}</small>
                </div>
                <strong className={movement.direction === "CREDIT" ? "good" : ""}>
                  {movement.direction === "CREDIT" ? "+" : "−"}
                  {formatXaf(movement.amount)}
                </strong>
              </div>
            ))
          )}
        </section>

        <section className="glass insight">
          <ChartNoAxesCombined />
          <p className="eyebrow">ANALYSE DES 30 DERNIERS JOURS</p>
          <h3>{insights ? formatXaf(insights.monthlySpend) : "—"} dépensés</h3>
          <p>
            {insights
              ? `Épargne projetée : ${formatXaf(insights.projectedSavings)} · score de gestion ${insights.score}/100.`
              : "L’analyse apparaîtra dès vos premières opérations."}
          </p>
          <Link className="primary" href="/assistant" style={{ marginTop: 16 }}>
            <Send size={16} /> Demander à Ahyème
          </Link>
        </section>
      </div>
    </>
  );
}
