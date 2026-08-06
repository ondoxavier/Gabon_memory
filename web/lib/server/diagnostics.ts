import { apiFetch } from "./http";
import { audit } from "./audit";
import { liveEndpoint, liveHeaders, requireMode } from "./providers";
import { readWallet } from "./sandbox/ledger";

const DOMAIN = "money" as const;

export type DiagnosticKind = "PIN_LOCKED" | "SIM_ISSUE" | "TRANSFER_PENDING" | "BALANCE_MISMATCH";

export type DiagnosticCheck = { label: string; status: string };

export type DiagnosticResult = {
  kind: DiagnosticKind;
  checkedAt: string;
  status: string;
  checks: DiagnosticCheck[];
  recommendation: string;
  requiresAgent: boolean;
  simulated: boolean;
};

export const DIAGNOSTIC_LABELS: Record<DiagnosticKind, string> = {
  PIN_LOCKED: "Code PIN bloqué",
  SIM_ISSUE: "Problème de SIM",
  TRANSFER_PENDING: "Transfert en attente",
  BALANCE_MISMATCH: "Solde incohérent",
};

type WalletState = { pinStatus: string; pinAttemptsLeft: number; simStatus: string; pukLocked: boolean } | null;

/**
 * Le diagnostic simulé s'appuie sur l'état réel du portefeuille de
 * démonstration : un compte au PIN valide ne doit pas répondre « verrouillé ».
 */
function evaluate(kind: DiagnosticKind, wallet: WalletState) {
  switch (kind) {
    case "PIN_LOCKED": {
      const locked = wallet?.pinStatus === "locked";
      return {
        status: locked ? "action_required" : "healthy",
        checks: [
          { label: "Ligne mobile reconnue", status: "passed" },
          { label: "Compte Moov Money actif", status: "passed" },
          { label: "Compteur de tentatives PIN", status: locked ? "blocked" : "passed" },
        ],
        recommendation: locked
          ? "Une réinitialisation sécurisée du code PIN doit être validée par le service client."
          : `Votre code PIN est fonctionnel (${wallet?.pinAttemptsLeft ?? 3} tentatives restantes avant blocage).`,
        requiresAgent: locked,
      };
    }
    case "SIM_ISSUE": {
      const puk = Boolean(wallet?.pukLocked) || wallet?.simStatus === "puk_required";
      return {
        status: puk ? "action_required" : "healthy",
        checks: [
          { label: "État de la ligne", status: puk ? "blocked" : "passed" },
          { label: "Association SIM / portefeuille", status: puk ? "review" : "passed" },
        ],
        recommendation: puk
          ? "Votre SIM demande un code PUK. Un agent Moov doit vérifier votre identité avant de le communiquer."
          : "La SIM est correctement associée à votre portefeuille Moov Money.",
        requiresAgent: puk,
      };
    }
    case "TRANSFER_PENDING":
      return {
        status: "monitoring",
        checks: [
          { label: "Transaction localisée", status: "passed" },
          { label: "Confirmation opérateur", status: "pending" },
        ],
        recommendation: "La transaction est toujours en traitement. Ne relancez pas un second transfert avant sa résolution.",
        requiresAgent: false,
      };
    case "BALANCE_MISMATCH":
    default:
      return {
        status: "review",
        checks: [
          { label: "Solde temps réel interrogé", status: "passed" },
          { label: "Rapprochement des opérations", status: "review" },
        ],
        recommendation: "Un rapprochement est nécessaire si le solde ne se met pas à jour après quelques minutes.",
        requiresAgent: true,
      };
  }
}

export async function runDiagnostic(customerId: string, kind: DiagnosticKind, reference?: string): Promise<DiagnosticResult> {
  const mode = requireMode(DOMAIN);

  if (mode === "live") {
    const remote = await apiFetch<Omit<DiagnosticResult, "kind" | "checkedAt" | "simulated">>(
      "Moov Money",
      liveEndpoint(DOMAIN, `/v1/customers/${encodeURIComponent(customerId)}/diagnostics`),
      { method: "POST", headers: liveHeaders(DOMAIN), body: JSON.stringify({ kind, reference }) },
    );
    await audit("diagnostic.run", "customer_account", "success", { metadata: { customerId, kind, reference } });
    return { kind, checkedAt: new Date().toISOString(), simulated: false, ...remote };
  }

  const wallet = await readWallet(customerId).catch(() => null);
  const result = evaluate(kind, wallet);
  await audit("diagnostic.run", "customer_account", "success", { metadata: { customerId, kind, reference } });
  return { kind, checkedAt: new Date().toISOString(), simulated: true, ...result };
}
