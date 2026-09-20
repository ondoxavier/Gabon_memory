import webpush, { type PushSubscription as WebPushSubscription, WebPushError } from "web-push";
import { db, hasDatabase } from "./db";

/**
 * Push web (VAPID). Le canal est optionnel : sans clés configurées, le socle
 * fonctionne exactement comme avant, avec les seules notifications in-app.
 */

export type PushPayload = {
  title: string;
  body: string;
  link?: string;
  type?: string;
};

export type BrowserSubscription = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
};

const publicKey = process.env.VAPID_PUBLIC_KEY?.trim() || process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() || "";
const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() || "";
// Le sujet VAPID accepte une URL : le site officiel Moov Money, à défaut d’une adresse dédiée.
const subject = process.env.VAPID_SUBJECT?.trim() || "https://moovmoney.ga";

let configured = false;

/** Le push est disponible dès lors que la paire VAPID et la base sont là. */
export function pushEnabled(): boolean {
  return Boolean(publicKey && privateKey && hasDatabase());
}

export function pushPublicKey(): string {
  return publicKey;
}

function ensureConfigured() {
  if (configured) return;
  webpush.setVapidDetails(subject, publicKey, privateKey);
  configured = true;
}

export async function saveSubscription(
  userId: string,
  subscription: BrowserSubscription,
  userAgent?: string,
): Promise<void> {
  if (!hasDatabase()) return;
  const data = {
    endpoint: subscription.endpoint,
    p256dh: subscription.keys.p256dh,
    auth: subscription.keys.auth,
    userAgent: userAgent?.slice(0, 255),
    userId,
    lastSeen: new Date(),
    failedAt: null,
  };
  // Un même appareil peut changer de compte : l'endpoint est réattribué.
  await db().pushSubscription.upsert({
    where: { endpoint: subscription.endpoint },
    create: data,
    update: data,
  });
}

export async function removeSubscription(userId: string, endpoint: string): Promise<void> {
  if (!hasDatabase()) return;
  await db().pushSubscription.deleteMany({ where: { userId, endpoint } });
}

export async function countSubscriptions(userId: string): Promise<number> {
  if (!hasDatabase()) return 0;
  return db().pushSubscription.count({ where: { userId } });
}

/**
 * Diffuse une notification à tous les appareils d'un usager.
 *
 * Ne lève jamais : un push est un confort, il ne doit pas faire échouer le
 * transfert ou la réclamation qui l'a déclenché. Les abonnements que le
 * service de push déclare morts (404/410) sont supprimés au passage.
 */
export async function sendPush(userId: string, payload: PushPayload): Promise<number> {
  if (!pushEnabled()) return 0;
  try {
    ensureConfigured();
    const subscriptions = await db().pushSubscription.findMany({ where: { userId } });
    if (subscriptions.length === 0) return 0;

    const body = JSON.stringify(payload);
    const results = await Promise.allSettled(
      subscriptions.map((row) => {
        const target: WebPushSubscription = {
          endpoint: row.endpoint,
          keys: { p256dh: row.p256dh, auth: row.auth },
        };
        return webpush.sendNotification(target, body, { TTL: 12 * 3600, urgency: "normal" });
      }),
    );

    const gone: string[] = [];
    let delivered = 0;
    results.forEach((result, index) => {
      if (result.status === "fulfilled") {
        delivered += 1;
        return;
      }
      const reason = result.reason;
      if (reason instanceof WebPushError && (reason.statusCode === 404 || reason.statusCode === 410)) {
        gone.push(subscriptions[index].endpoint);
      } else {
        console.error("push non délivré", reason);
      }
    });

    if (gone.length > 0) {
      await db().pushSubscription.deleteMany({ where: { endpoint: { in: gone } } });
    }
    return delivered;
  } catch (error) {
    console.error("push non émis", error);
    return 0;
  }
}
