import { db, hasDatabase } from "./db";
import { readWallet } from "./sandbox/ledger";
import { getKycApplication } from "./kyc";
import type { AuthenticatedUser } from "./auth";

export type SecurityFactor = {
  id: string;
  label: string;
  detail: string;
  satisfied: boolean;
  weight: number;
  action?: string;
};

export type SecurityDevice = {
  id: string;
  label: string;
  deviceType: string;
  backedUp: boolean;
  transports: string[];
  createdAt: string;
  lastUsedAt: string | null;
};

export type SecurityEvent = { action: string; outcome: string; createdAt: string };

export type SecurityOverview = {
  score: number;
  factors: SecurityFactor[];
  devices: SecurityDevice[];
  events: SecurityEvent[];
  simulated: boolean;
};

const BASE_SCORE = 40;

const SECURITY_ACTIONS = ["webauthn.register", "webauthn.authenticate", "webauthn.revoke", "profile.update", "kyc.submit", "kyc.review"];

function deviceLabel(device: { label: string | null; deviceType: string; transports: string[] }) {
  if (device.label) return device.label;
  if (device.transports.includes("internal")) return "Appareil de confiance";
  if (device.transports.includes("hybrid")) return "Téléphone associé";
  return device.deviceType === "singleDevice" ? "Clé de cet appareil" : "Clé de sécurité";
}

/**
 * Le score de sécurité est la somme des facteurs réellement satisfaits par le
 * compte : il doit bouger quand l'utilisateur enrôle une passkey ou valide son
 * identité, sans quoi il n'a aucune valeur pour l'utilisateur.
 */
export async function securityOverview(user: AuthenticatedUser): Promise<SecurityOverview> {
  const devices: SecurityDevice[] = [];
  const events: SecurityEvent[] = [];

  if (hasDatabase()) {
    const credentials = await db().webAuthnCredential.findMany({
      where: { userId: user.id, revokedAt: null },
      orderBy: [{ lastUsedAt: "desc" }, { createdAt: "desc" }],
    });
    credentials.forEach((credential) =>
      devices.push({
        id: credential.id,
        label: deviceLabel(credential),
        deviceType: credential.deviceType,
        backedUp: credential.backedUp,
        transports: credential.transports,
        createdAt: credential.createdAt.toISOString(),
        lastUsedAt: credential.lastUsedAt?.toISOString() ?? null,
      }),
    );

    const auditEvents = await db().auditEvent.findMany({
      where: { userId: user.id, action: { in: SECURITY_ACTIONS } },
      orderBy: { createdAt: "desc" },
      take: 8,
    });
    auditEvents.forEach((event) =>
      events.push({ action: event.action, outcome: event.outcome, createdAt: event.createdAt.toISOString() }),
    );
  }

  const wallet = await readWallet(user.phone).catch(() => null);
  const kyc = await getKycApplication(user.phone).catch(() => null);

  const factors: SecurityFactor[] = [
    {
      id: "passkey",
      label: "Passkey enrôlée",
      detail: devices.length
        ? `${devices.length} appareil${devices.length > 1 ? "s" : ""} de confiance associé${devices.length > 1 ? "s" : ""}.`
        : "Aucune passkey : vos paiements reposent uniquement sur le code de confirmation.",
      satisfied: devices.length > 0,
      weight: 25,
      action: devices.length ? undefined : "enroll-passkey",
    },
    {
      id: "passkey-backup",
      label: "Second appareil de secours",
      detail: devices.length > 1 ? "Vous pouvez vous connecter même en cas de perte d’un appareil." : "Ajoutez un second appareil pour ne jamais perdre l’accès.",
      satisfied: devices.length > 1,
      weight: 5,
      action: devices.length > 1 ? undefined : "enroll-passkey",
    },
    {
      id: "kyc",
      label: "Identité vérifiée",
      detail:
        kyc?.status === "APPROVED"
          ? "Votre pièce d’identité a été validée : plafonds relevés."
          : kyc
            ? "Votre dossier est en cours de vérification."
            : "Vérifiez votre identité pour relever vos plafonds Moov Money.",
      satisfied: kyc?.status === "APPROVED",
      weight: 20,
      action: kyc?.status === "APPROVED" ? undefined : "start-kyc",
    },
    {
      id: "pin",
      label: "Code PIN opérationnel",
      detail: wallet?.pinStatus === "locked" ? "Votre code PIN est verrouillé : contactez le service client." : "Votre code PIN Moov Money est actif.",
      satisfied: wallet?.pinStatus !== "locked",
      weight: 10,
      action: wallet?.pinStatus === "locked" ? "open-support" : undefined,
    },
    {
      id: "sim",
      label: "SIM active",
      detail: wallet?.pukLocked ? "Votre SIM demande un code PUK : un agent doit vérifier votre identité." : "Votre SIM est active et associée à votre portefeuille.",
      satisfied: !wallet?.pukLocked,
      weight: 5,
      action: wallet?.pukLocked ? "open-support" : undefined,
    },
  ];

  const earned = factors.filter((factor) => factor.satisfied).reduce((sum, factor) => sum + factor.weight, 0);

  return {
    score: Math.min(100, BASE_SCORE + earned),
    factors,
    devices,
    events,
    simulated: !hasDatabase(),
  };
}
