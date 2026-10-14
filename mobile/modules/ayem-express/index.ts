import { requireOptionalNativeModule } from "expo";

/**
 * Ayem hors de l'application (Android) : la fenêtre Ayem s'ouvre par-dessus
 * l'écran en cours depuis la tuile des réglages rapides, le widget, les raccourcis
 * de l'icône, l'appui long du téléphone (Ayem choisie comme assistant numérique)
 * ou le mot d'éveil « Ok Ayem ».
 *
 * Sans le module natif (tests, web), chaque fonction répond « indisponible ».
 */

type Subscription = { remove(): void };

export type WakeWordStatus = {
  /** Écoute du mot d'éveil en cours (service au premier plan, notification visible). */
  running: boolean;
  /** Échantillons « Ok Ayem » enregistrés pour cette personne (3 nécessaires). */
  samples: number;
  /** Ayem peut s'afficher depuis l'arrière-plan (autorisation « par-dessus les autres applications »). */
  canShowFromBackground: boolean;
};

export type EnrollResult = { ok: boolean; samples: number; reason?: "silence" | "trop_court" | "trop_long" | "micro" };

type NativeAyemExpress = {
  getLaunch(): { trigger?: string; intent?: string } | null;
  isLocked(): boolean;
  requestUnlock(): Promise<boolean>;
  close(): void;
  openApp(path: string | null): void;
  openExpress(intent: string): void;
  isDefaultAssistant(): boolean;
  openAssistantSettings(): void;
  canRequestTile(): boolean;
  requestAddTile(): Promise<string>;
  canPinWidget(): boolean;
  requestPinWidget(): Promise<boolean>;
  wakeWordStatus(): WakeWordStatus;
  enrollWakeWord(): Promise<EnrollResult>;
  resetWakeWord(): void;
  startWakeWord(): Promise<boolean>;
  stopWakeWord(): void;
  openOverlaySettings(): void;
  takeWakeAudio(): string | null;
  addListener(event: "onLaunch", listener: (launch: { trigger?: string; intent?: string }) => void): Subscription;
};

const native = requireOptionalNativeModule<NativeAyemExpress>("AyemExpress");

export const expressAvailable = Boolean(native);

export function getLaunch(): { trigger?: string; intent?: string } | null {
  return native?.getLaunch() ?? null;
}

/** Nouveau déclenchement alors que la fenêtre est déjà ouverte (tuile touchée une seconde fois…). */
export function onLaunch(listener: (launch: { trigger?: string; intent?: string }) => void): Subscription {
  return native?.addListener("onLaunch", listener) ?? { remove() {} };
}

export function isLocked(): boolean {
  return native?.isLocked() ?? false;
}

/** Demande de déverrouillage (empreinte, schéma, code du téléphone) ; vrai si le téléphone est déverrouillé. */
export async function requestUnlock(): Promise<boolean> {
  if (!native) return true;
  return native.requestUnlock().catch(() => false);
}

export function closeExpress() {
  native?.close();
}

/** Ouvre l'application complète (connexion, historique). */
export function openApp(path?: string) {
  native?.openApp(path ?? null);
}

export function openExpress(intent: "talk" | "send" | "withdraw" | "balance" = "talk") {
  native?.openExpress(intent);
}

export function isDefaultAssistant(): boolean {
  return native?.isDefaultAssistant() ?? false;
}

export function openAssistantSettings() {
  native?.openAssistantSettings();
}

export function canRequestTile(): boolean {
  return native?.canRequestTile() ?? false;
}

/** « added », « already », « refused » ou « unsupported ». */
export async function requestAddTile(): Promise<string> {
  if (!native) return "unsupported";
  return native.requestAddTile().catch(() => "unsupported");
}

export function canPinWidget(): boolean {
  return native?.canPinWidget() ?? false;
}

export async function requestPinWidget(): Promise<boolean> {
  if (!native) return false;
  return native.requestPinWidget().catch(() => false);
}

export function wakeWordStatus(): WakeWordStatus {
  return native?.wakeWordStatus() ?? { running: false, samples: 0, canShowFromBackground: false };
}

/** Enregistre un « Ok Ayem » prononcé par la personne (2,5 s au plus), analysé sur le téléphone. */
export async function enrollWakeWord(): Promise<EnrollResult> {
  if (!native) return { ok: false, samples: 0, reason: "micro" };
  return native.enrollWakeWord().catch(() => ({ ok: false, samples: 0, reason: "micro" as const }));
}

export function resetWakeWord() {
  native?.resetWakeWord();
}

export async function startWakeWord(): Promise<boolean> {
  if (!native) return false;
  return native.startWakeWord().catch(() => false);
}

export function stopWakeWord() {
  native?.stopWakeWord();
}

export function openOverlaySettings() {
  native?.openOverlaySettings();
}

/** Fin de phrase entendue après « Ok Ayem » (PCM 16 bits à 16 kHz, base64), remise une seule fois. */
export function takeWakeAudio(): string | null {
  return native?.takeWakeAudio() ?? null;
}
