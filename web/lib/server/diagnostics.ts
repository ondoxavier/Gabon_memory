import { audit } from "./audit";
import { requireMode } from "./providers";
import { readWallet } from "./sandbox/ledger";
import { assertMerchantSuccess, moovMerchantClient, toMsisdn } from "./moov-merchant";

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

type Evaluation = Omit<DiagnosticResult, "kind" | "checkedAt" | "simulated">;

function formatXaf(amount: number) {
  return `${Math.round(amount).toLocaleString("fr-FR").replace(/\u202f|\u00a0/g, " ")} FCFA`;
}

/**
 * Diagnostic live sur l'API marchand Moov Money : statut d'abonné (KYC), solde
 * et statut de transaction. L'API n'expose pas l'état du code PIN ; le
 * diagnostic le dit plutôt que de l'inventer.
 */
async function evaluateLive(customerId: string, kind: DiagnosticKind, reference?: string): Promise<Evaluation> {
  const client = moovMerchantClient();
  const msisdn = toMsisdn(customerId, client.config.msisdnPrefix);

  switch (kind) {
    case "TRANSFER_PENDING": {
      if (!reference) {
        return {
          status: "review",
          checks: [{ label: "Référence de transaction", status: "missing" }],
          recommendation: "Indiquez la référence de l’opération pour interroger l’opérateur.",
          requiresAgent: false,
        };
      }
      const response = await client.getTransactionStatus(reference);
      const done = response.isSuccess;
      const pending = response.isPending;
      const missing = response.statusCode === 94;
      return {
        status: done ? "healthy" : pending ? "monitoring" : "action_required",
        checks: [
          { label: "Transaction localisée", status: missing ? "failed" : "passed" },
          { label: "Confirmation opérateur", status: done ? "passed" : pending ? "pending" : "failed" },
        ],
        recommendation: done
          ? "L’opérateur confirme la transaction. Le bénéficiaire a été crédité."
          : pending
            ? "La transaction est toujours en traitement chez l’opérateur. Ne relancez pas un second transfert avant sa résolution."
            : `L’opérateur indique : ${response.label}`,
        requiresAgent: !done && !pending,
      };
    }
    case "SIM_ISSUE": {
      const kyc = assertMerchantSuccess(await client.getMobileStatus(msisdn)).mobileStatus();
      const active = (kyc.subscriberStatus || "").toUpperCase() === "ACTIVE";
      return {
        status: active ? "healthy" : "action_required",
        checks: [
          { label: "État de la ligne", status: active ? "passed" : "blocked" },
          { label: "Compte Moov Money", status: kyc.subscriberStatus ? "passed" : "review" },
        ],
        recommendation: active
          ? "La ligne est active et associée à un compte Moov Money."
          : `Statut de l’abonné chez l’opérateur : ${kyc.subscriberStatus || "inconnu"}. Un agent Moov doit vérifier votre identité.`,
        requiresAgent: !active,
      };
    }
    case "PIN_LOCKED": {
      const kyc = assertMerchantSuccess(await client.getMobileStatus(msisdn)).mobileStatus();
      const active = (kyc.subscriberStatus || "").toUpperCase() === "ACTIVE";
      return {
        status: active ? "review" : "action_required",
        checks: [
          { label: "Ligne mobile reconnue", status: "passed" },
          { label: "Compte Moov Money actif", status: active ? "passed" : "blocked" },
          { label: "Compteur de tentatives PIN", status: "unavailable" },
        ],
        recommendation: "L’état du code PIN n’est pas exposé par l’opérateur : la réinitialisation sécurisée passe par le service client Moov Money.",
        requiresAgent: true,
      };
    }
    case "BALANCE_MISMATCH":
    default: {
      const balance = assertMerchantSuccess(await client.getBalance(msisdn)).balance();
      return {
        status: "review",
        checks: [
          { label: "Solde temps réel interrogé", status: "passed" },
          { label: "Rapprochement des opérations", status: "review" },
        ],
        recommendation: `Solde confirmé par l’opérateur : ${formatXaf(balance)}. Un rapprochement reste nécessaire si l’écart persiste après quelques minutes.`,
        requiresAgent: true,
      };
    }
  }
}

export async function runDiagnostic(customerId: string, kind: DiagnosticKind, reference?: string): Promise<DiagnosticResult> {
  const mode = requireMode(DOMAIN);

  if (mode === "live") {
    const result = await evaluateLive(customerId, kind, reference);
    await audit("diagnostic.run", "customer_account", "success", { metadata: { customerId, kind, reference } });
    return { kind, checkedAt: new Date().toISOString(), simulated: false, ...result };
  }

  const wallet = await readWallet(customerId).catch(() => null);
  const result = evaluate(kind, wallet);
  await audit("diagnostic.run", "customer_account", "success", { metadata: { customerId, kind, reference } });
  return { kind, checkedAt: new Date().toISOString(), simulated: true, ...result };
}
