import { db, hasDatabase } from "./db";
import { sendPush } from "./push";
import { sandboxAccountSeed } from "../sandbox-dataset";

export type NotificationInput = {
  type: string;
  title: string;
  body: string;
  link?: string;
  severity?: "info" | "success" | "warning" | "critical";
};

export type NotificationItem = {
  id: string;
  type: string;
  title: string;
  body: string;
  link?: string;
  severity: string;
  readAt: string | null;
  createdAt: string;
};

/**
 * Flux volatile utilisé quand aucune base n'est configurée : les événements de
 * domaine restent visibles le temps de la session de démonstration.
 */
const memory = new Map<string, NotificationItem[]>();

function seedFeed(customerId: string): NotificationItem[] {
  const seed = sandboxAccountSeed(customerId);
  if (!seed) return [];
  return seed.notifications.map((notification, index) => ({
    id: `seed-${index}`,
    type: notification.type,
    title: notification.title,
    body: notification.body,
    link: notification.link,
    severity: notification.severity,
    readAt: notification.read ? new Date(Date.now() - notification.ageHours * 3600 * 1000).toISOString() : null,
    createdAt: new Date(Date.now() - notification.ageHours * 3600 * 1000).toISOString(),
  }));
}

function memoryFeed(customerId: string): NotificationItem[] {
  const existing = memory.get(customerId);
  if (existing) return existing;
  const feed = seedFeed(customerId);
  memory.set(customerId, feed);
  return feed;
}

/** Émet une notification pour un événement de domaine. Ne doit jamais faire échouer l'opération métier. */
export async function notify(customerId: string, input: NotificationInput): Promise<void> {
  const severity = input.severity ?? "info";
  try {
    if (!hasDatabase()) {
      memoryFeed(customerId).unshift({
        id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        ...input,
        severity,
        readAt: null,
        createdAt: new Date().toISOString(),
      });
      return;
    }
    const user = await db().user.findUnique({ where: { phone: customerId }, select: { id: true } });
    if (!user) return;
    await db().notification.create({
      data: { type: input.type, title: input.title, body: input.body, link: input.link, severity, userId: user.id },
    });
    // Le push est greffé ici plutôt que sur chaque appelant : tous les
    // événements de domaine (transaction, réclamation, identité, offre)
    // remontent déjà par cette fonction.
    await sendPush(user.id, {
      title: input.title,
      body: input.body,
      link: input.link,
      type: input.type,
    });
  } catch (error) {
    console.error("notification non émise", error);
  }
}

export async function listNotifications(userId: string, customerId: string): Promise<NotificationItem[]> {
  if (!hasDatabase()) return memoryFeed(customerId);
  const rows = await db().notification.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 100 });
  return rows.map((row) => ({
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    link: row.link ?? undefined,
    severity: row.severity,
    readAt: row.readAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function markAllRead(userId: string, customerId: string): Promise<number> {
  if (!hasDatabase()) {
    const feed = memoryFeed(customerId);
    const unread = feed.filter((item) => !item.readAt);
    const now = new Date().toISOString();
    unread.forEach((item) => (item.readAt = now));
    return unread.length;
  }
  const result = await db().notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } });
  return result.count;
}

export async function unreadCount(userId: string, customerId: string): Promise<number> {
  if (!hasDatabase()) return memoryFeed(customerId).filter((item) => !item.readAt).length;
  return db().notification.count({ where: { userId, readAt: null } });
}
