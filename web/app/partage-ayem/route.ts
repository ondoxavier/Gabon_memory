import { NextResponse } from "next/server";

/**
 * Cible de partage de la PWA (`share_target` du manifeste). Le service worker la sert
 * lui-même et garde le contenu partagé sur l'appareil ; si la requête arrive jusqu'ici
 * (service worker pas encore actif), Ayem s'ouvre sans lire ni garder ce contenu.
 */
export function POST(request: Request) {
  return NextResponse.redirect(new URL("/assistant?ayem=partage", request.url), 303);
}
