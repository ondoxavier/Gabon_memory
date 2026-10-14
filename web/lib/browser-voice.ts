/**
 * Repli vocal du navigateur, quand l'API n'a renvoyé aucun son.
 *
 * Règles voix (AGENTS.md) :
 * - AYEM a toujours une voix de femme : seule une voix française répertoriée comme
 *   féminine est retenue, de préférence d'Afrique francophone ; une voix au genre
 *   inconnu n'est jamais prise (la phrase enregistrée d'Ayem prend le relais) ;
 * - une réponse en fang, en yipunu ou en myènè (OBIANG, MOUSSAVOU, IGONDJO) n'est
 *   jamais lue par une voix française du navigateur : sans fichier audio, le texte
 *   reste affiché.
 */

export type VoiceLike = { name: string; lang: string };

// Noms de voix féminines connus (macOS, iOS, Windows, Chrome, Android).
const FEMALE = [
  /am[ée]lie/i, /audrey/i, /aur[ée]lie/i, /marie/i, /julie/i, /c[ée]line/i, /hortense/i,
  /denise/i, /virginie/i, /[ée]lo[iï]se/i, /vivienne/i, /brigitte/i, /jos[ée]phine/i,
  /yvette/i, /coralie/i, /c[ée]leste/i, /chantal/i, /sylvie/i, /\bl[ée]a\b/i, /\bflo\b/i,
  /sandy/i, /shelley/i, /grandma|grand-m[èe]re/i, /google fran[cç]ais/i, /female|femme/i,
];
// Noms de voix masculines connus : jamais pour Ayem.
const MALE = [
  /thomas/i, /daniel/i, /nicolas/i, /henri/i, /\bpaul\b/i, /claude/i, /jacques/i, /r[ée]my/i,
  /alain/i, /antoine/i, /j[ée]r[ôo]me/i, /maurice/i, /\byves\b/i, /fabrice/i, /guillaume/i,
  /\bjean\b/i, /alexandre/i, /gr[ée]goire/i, /eddy/i, /\breed\b/i, /rocko/i,
  /grandpa|grand-p[èe]re/i, /\bmale\b|homme/i,
];
const AFRICAN_FRENCH = /^fr[-_](CM|GA|CD|CG|CI|SN|BJ|TG|ML|BF|NE|GN|CF|TD|RW|BI|DJ|MG)$/i;

const isFrench = (v: VoiceLike) => /^fr([-_]|$)/i.test(v.lang || "");
const isMale = (v: VoiceLike) => MALE.some((r) => r.test(v.name || ""));
const isFemale = (v: VoiceLike) => !isMale(v) && FEMALE.some((r) => r.test(v.name || ""));

/** Voix du navigateur pour Ayem et hauteur à appliquer, ou null si aucune ne convient. */
export function pickAyemVoice<T extends VoiceLike>(voices: readonly T[]): { voice: T; pitch: number } | null {
  const french = voices.filter(isFrench);
  const female = french.filter(isFemale);
  const african = female.find((v) => AFRICAN_FRENCH.test(v.lang));
  if (african) return { voice: african, pitch: 1 };
  if (female.length) return { voice: female[0], pitch: 1 };
  // Voix au genre inconnu ou masculine : refusée (règle voix 4). L'appelant joue alors
  // la phrase enregistrée d'Ayem « Ma réponse s'affiche à l'écran ».
  return null;
}

/** La réponse peut-elle être lue par la voix du navigateur ? Jamais pour une langue natale. */
export function browserMaySpeak(detectedLanguage?: string, hasPersona?: boolean): boolean {
  if (hasPersona) return false;
  const lang = (detectedLanguage || "fr").toLowerCase();
  return lang === "fr" || lang === "en";
}

/**
 * Règle « jamais de réponse muette » : phrases enregistrées par la voix d'Ayem, jouées
 * quand ni l'API ni le navigateur ne peuvent dire la réponse (aucune voix féminine,
 * réponse native sans fichier) ou quand le tour vocal a échoué.
 */
export const AYEM_FALLBACK_CLIPS = {
  /** « Ma réponse s'affiche à l'écran. » */
  screen: "/voice/ayem-ecran.mp3",
  /** « Je n'ai pas pu vous entendre. Pouvez-vous répéter, s'il vous plaît ? » */
  repeat: "/voice/ayem-repeter.mp3",
} as const;

/**
 * Accueil parlé d'Ayem quand on touche son visage. Aucun clip d'accueil n'est
 * enregistré sous `public/voice` : la voix féminine française du navigateur le
 * lit (règle 4). L'assistante s'y présente comme assistante virtuelle.
 */
export const AYEM_WELCOME_FR =
  "Bonjour, je suis Ayem, votre assistante virtuelle Moov Money. Je vous réponds en français.";

/** Voix du navigateur, en attendant au plus `waitMs` qu'elles soient chargées (chargement asynchrone sur certains navigateurs). */
async function loadVoices(waitMs = 900): Promise<SpeechSynthesisVoice[]> {
  const synth = typeof window !== "undefined" ? window.speechSynthesis : undefined;
  if (!synth) return [];
  const now = synth.getVoices();
  if (now.length) return now;
  return new Promise((resolve) => {
    const done = () => {
      synth.removeEventListener?.("voiceschanged", done);
      window.clearTimeout(timer);
      resolve(synth.getVoices());
    };
    const timer = window.setTimeout(done, waitMs);
    synth.addEventListener?.("voiceschanged", done);
  });
}

export type SpeakHandlers = { onStart?: () => void; onEnd?: () => void };

/**
 * Lit un texte FRANÇAIS avec une voix féminine du navigateur (règle voix 4).
 * À n'appeler que pour une phrase d'Ayem en français : jamais pour une réponse
 * en fang, en yipunu ou en myènè. Retourne false si aucune voix féminine n'est disponible,
 * pour que l'appelant joue la phrase enregistrée « Ma réponse s'affiche à l'écran ».
 */
export async function speakFrenchAsAyem(text: string, handlers: SpeakHandlers = {}): Promise<boolean> {
  if (typeof window === "undefined" || !window.speechSynthesis || !text.trim()) return false;
  const picked = pickAyemVoice(await loadVoices());
  if (!picked) return false;
  const synth = window.speechSynthesis;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.voice = picked.voice;
  u.lang = picked.voice.lang || "fr-FR";
  u.pitch = picked.pitch;
  u.rate = 0.98;
  u.onstart = () => handlers.onStart?.();
  u.onend = () => handlers.onEnd?.();
  u.onerror = () => handlers.onEnd?.();
  synth.speak(u);
  return true;
}
