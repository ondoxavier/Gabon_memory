/* Moov Assist — service worker : cache applicatif, repli hors-ligne, push web. */

const VERSION = "moov-assist-v4";
const SHELL = `${VERSION}-shell`;
const ASSETS = `${VERSION}-assets`;
const OFFLINE_URL = "/offline.html";

/** Servi tel quel sans réseau : la page de repli et son habillage. */
const PRECACHE = [
  OFFLINE_URL,
  "/manifest.webmanifest",
  "/icons/icon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      // `addAll` échoue en bloc dès qu'une entrée manque : on tolère les
      // absences pour ne pas empêcher l'installation du worker.
      .then((cache) => Promise.allSettled(PRECACHE.map((url) => cache.add(url))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => !key.startsWith(VERSION)).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

/** En développement (`next dev`), les chunks gardent le même nom d'un build à
 *  l'autre : les servir depuis le cache fige une version périmée de l'application
 *  (constaté le 7 oct. 2026 : le personnage OBIANG n'apparaissait pas alors que
 *  le code était bon). Sur localhost, le service worker laisse donc tout passer. */
const DEV_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const IS_DEV = DEV_HOSTS.has(self.location.hostname);

/** Ressources versionnées par le build : immuables, donc servies depuis le cache. */
function isImmutableAsset(url) {
  if (IS_DEV) return false;
  return url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/");
}

async function networkFirstDocument(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const copy = response.clone();
      caches.open(SHELL).then((cache) => cache.put(request, copy));
    }
    return response;
  } catch {
    return (await caches.match(request)) || (await caches.match(OFFLINE_URL)) || Response.error();
  }
}

async function cacheFirstAsset(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    const copy = response.clone();
    caches.open(ASSETS).then((cache) => cache.put(request, copy));
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Les réponses métier ne doivent jamais être resservies : un solde ou un
  // statut de réclamation périmé est pire qu'une erreur réseau.
  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate" || request.destination === "document") {
    if (IS_DEV) return;
    event.respondWith(networkFirstDocument(request));
    return;
  }
  if (isImmutableAsset(url)) {
    event.respondWith(cacheFirstAsset(request));
  }
});

/* ————————————————————— Push web ————————————————————— */

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { title: "Moov Assist", body: event.data ? event.data.text() : "" };
  }

  const title = payload.title || "Moov Assist";
  const options = {
    body: payload.body || "",
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    lang: "fr",
    // Regrouper par type évite d'empiler cinq alertes de transaction.
    tag: payload.tag || payload.type || "moov-assist",
    renotify: Boolean(payload.tag || payload.type),
    timestamp: Date.now(),
    data: { url: payload.link || "/notifications" },
    actions: [{ action: "open", title: "Ouvrir" }],
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/notifications", self.location.origin);

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      // Réutiliser un onglet déjà ouvert plutôt qu'en empiler un nouveau.
      for (const client of windows) {
        if (new URL(client.url).origin === target.origin && "focus" in client) {
          client.navigate(target.href).catch(() => undefined);
          return client.focus();
        }
      }
      return self.clients.openWindow(target.href);
    }),
  );
});

/**
 * Le navigateur peut invalider un abonnement (rotation de clés, expiration) :
 * on le renouvelle et on le repousse au serveur pour ne pas perdre le canal.
 */
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      const applicationServerKey = event.oldSubscription?.options?.applicationServerKey;
      if (!applicationServerKey) return;
      const subscription = await self.registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      });
      await fetch("/api/push", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ subscription }),
      }).catch(() => undefined);
    })(),
  );
});
