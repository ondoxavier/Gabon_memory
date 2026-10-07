import type { Prisma, TransactionType } from "@prisma/client";
import { db, hasDatabase } from "./db";
import { listMovements } from "./sandbox/ledger";
import { isSimulated } from "./providers";

export type InsightCategory = { type: string; amount: number };

export type FinancialInsights = {
  monthlySpend: number;
  projectedSavings: number;
  score: number;
  categories: InsightCategory[];
  periodStart: string;
  simulated: boolean;
};

const WINDOW_DAYS = 30;

function scoreFor(monthlySpend: number, categories: InsightCategory[]) {
  if (!monthlySpend) return 75;
  const airtime = categories.find((category) => category.type === "AIRTIME")?.amount ?? 0;
  return Math.max(40, Math.min(95, Math.round(90 - (airtime / monthlySpend) * 20)));
}

function summarize(categories: InsightCategory[], periodStart: Date, simulated: boolean): FinancialInsights {
  const monthlySpend = categories.reduce((sum, category) => sum + category.amount, 0);
  return {
    monthlySpend,
    projectedSavings: Math.max(0, Math.round((monthlySpend * 0.09) / 1000) * 1000),
    score: scoreFor(monthlySpend, categories),
    categories,
    periodStart: periodStart.toISOString(),
    simulated,
  };
}

/**
 * Analyse des dépenses des 30 derniers jours. Seuls les débits sont comptés :
 * inclure les crédits gonflerait artificiellement le montant dépensé.
 */
export async function financialInsights(userId: string, customerId?: string): Promise<FinancialInsights> {
  const since = new Date();
  since.setDate(since.getDate() - WINDOW_DAYS);

  if (!hasDatabase()) {
    // Un compte hors jeu de démonstration n'a pas d'historique : l'accueil doit
    // afficher une analyse vide plutôt que de tomber en erreur.
    const movements = customerId ? await listMovements(customerId, 100).catch(() => []) : [];
    const buckets = new Map<string, number>();
    movements
      .filter((movement) => movement.direction === "DEBIT" && new Date(movement.createdAt) >= since)
      .forEach((movement) => buckets.set(movement.type, (buckets.get(movement.type) ?? 0) + movement.amount));
    return summarize([...buckets].map(([type, amount]) => ({ type, amount })), since, true);
  }

  const groups = await db().transaction.groupBy({
    by: ["type"],
    where: { userId, direction: "DEBIT", createdAt: { gte: since }, status: { in: ["PROCESSING", "COMPLETED"] } },
    _sum: { amount: true },
  });
  const categories = groups.map((group: { type: TransactionType; _sum: { amount: Prisma.Decimal | null } }) => ({
    type: group.type,
    amount: Number(group._sum.amount || 0),
  }));
  return summarize(categories, since, isSimulated("money"));
}
