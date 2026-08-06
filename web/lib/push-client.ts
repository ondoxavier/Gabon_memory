import { api } from "./api-client";

/**
 * Abonnement Web Push côté navigateur.
 *
 * Le canal est optionnel et jamais imposé : la permission n'est demandée
 * qu'à la suite d'un geste explicite de l'usager, sans quoi Chrome et Safari
 * pénalisent durablement le domaine.
 */

export type PushStatus = {
  /** Le navigateur sait faire du push (hors Safari iOS non installé en PWA). */
  supported: boolean;
  /** Le serveur a des clés VAPID configurées. */
  configured: boolean;
  permission: NotificationPermission;
  subscribed: boolean;
};

/** La clé VAPID transite en base64url ; l'API attend un Uint8Array. */
function decodeKey(base64: string): Uint8Array {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  return Uint8Array.from([...raw].map((char) => char.charCodeAt(0)));
}

export function pushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!pushSupported()) return null;
  return navigator.serviceWorker.ready.catch(() => null);
}

export async function pushStatus(): Promise<PushStatus> {
  const supported = pushSupported();
  const base: PushStatus = { supported, configured: false, permission: "default", subscribed: false };
  if (!supported) return base;

  base.permission = Notification.permission;
  const server = await api.get<{ enabled: boolean; publicKey: string | null }>("/api/push");
  base.configured = server.ok && server.data.enabled;

  const worker = await registration();
  base.subscribed = Boolean(await worker?.pushManager.getSubscription());
  return base;
}

/** Demande la permission puis enregistre l'abonnement. Retourne l'erreur à afficher, ou `undefined`. */
export async function subscribeToPush(): Promise<string | undefined> {
  if (!pushSupported()) return "Ce navigateur ne prend pas en charge les notifications push.";

  const server = await api.get<{ enabled: boolean; publicKey: string | null }>("/api/push");
  if (!server.ok) return server.error;
  if (!server.data.enabled || !server.data.publicKey) {
    return "Le push web n'est pas encore activé sur cet environnement.";
  }

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    return permission === "denied"
      ? "Notifications refusées. Autorisez-les dans les réglages du navigateur pour ce site."
      : "Permission non accordée.";
  }

  const worker = await registration();
  if (!worker) return "Service worker indisponible.";

  const subscription =
    (await worker.pushManager.getSubscription()) ||
    (await worker.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodeKey(server.data.publicKey) as BufferSource,
    }));

  const saved = await api.post<{ subscribed: boolean }>("/api/push", {
    subscription: subscription.toJSON(),
  });
  return saved.ok ? undefined : saved.error;
}

export async function unsubscribeFromPush(): Promise<string | undefined> {
  const worker = await registration();
  const subscription = await worker?.pushManager.getSubscription();
  if (!subscription) return undefined;

  // Le serveur d'abord : si l'appel échoue, l'abonnement local reste valide
  // et l'usager peut réessayer sans se retrouver dans un état incohérent.
  const removed = await api.del<{ subscribed: boolean }>("/api/push", { endpoint: subscription.endpoint });
  if (!removed.ok) return removed.error;
  await subscription.unsubscribe().catch(() => undefined);
  return undefined;
}
