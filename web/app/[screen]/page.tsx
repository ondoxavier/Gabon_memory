import MoovApp from "../../components/MoovApp";

/**
 * Écrans servis. Les écrans réservés (`conseiller`, `admin`, `superadmin`) sont
 * aussi filtrés par `proxy.ts` et par l'application selon le rôle ; leurs
 * données ne sortent que par des routes d'API gardées par `requireRole`.
 */
const screens = ["dashboard", "assistant", "payments", "support", "kyc", "security", "notifications", "offers", "profile", "auth", "conseiller", "admin", "superadmin"];

export function generateStaticParams() {
  return screens.map((screen) => ({ screen }));
}

export default async function ScreenPage({ params }: { params: Promise<{ screen: string }> }) {
  const { screen } = await params;
  return <MoovApp initialScreen={screens.includes(screen) ? screen : "assistant"} />;
}
