import { IntegrationError } from "../http";
import { MoovMerchantConfigError, resolveMerchantConfig, type MoovMerchantConfig } from "./config";
import { MoovMerchantResponse } from "./response";
import {
  buildAirtimeRequest,
  buildCashInRequest,
  buildGetBalanceRequest,
  buildGetMobileStatusRequest,
  buildPushTransactionRequest,
  buildPushWithPendingRequest,
  buildTransactionStatusRequest,
  buildTransferFloozRequest,
  isSoapFault,
  parseSoapFault,
  parseSoapPayload,
  SoapParseError,
} from "./soap";
import { isBusinessRefusal } from "./status";
import { buildMerchantToken } from "./token";

export const MOOV_MERCHANT_SERVICE = "Moov Money";

/** Panne ou refus technique côté opérateur (SOAP Fault, HTTP ≥ 400, réponse illisible, délai). */
export class MoovMerchantError extends IntegrationError {
  constructor(message: string, status = 502, public faultCode?: string) {
    super(MOOV_MERCHANT_SERVICE, status, message);
    this.name = "MoovMerchantError";
  }
}

/** Réponse lisible dont le code de statut n'est ni succès ni attente. */
export class MoovMerchantStatusError extends IntegrationError {
  constructor(public response: MoovMerchantResponse) {
    super(MOOV_MERCHANT_SERVICE, isBusinessRefusal(response.statusCode) ? 422 : 502, response.label);
    this.name = "MoovMerchantStatusError";
  }

  get code(): number {
    return this.response.statusCode;
  }
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export type PushInput = { msisdn: string; amount: number; message: string; data1?: string; data2?: string; fee?: number };
export type TransferFloozInput = { destination: string; amount: number; referenceId: string; walletId?: string; data?: string };
export type SubscriberTransactionInput = { destination: string; amount: number; referenceId: string; remarks?: string };

function assertAmount(amount: number) {
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new MoovMerchantConfigError("Le montant transmis à Moov Money doit être un entier strictement positif (francs CFA).");
  }
}

/**
 * Client de l'API marchand Moov Money (contrat SOAP « UssdPush »).
 * Huit opérations, identiques au SDK PHP de référence :
 * Push, PushWithPending, getTransactionStatus, transferFlooz, getBalance,
 * getMobileAccountStatus, cashintrans, airtimetrans.
 */
export class MoovMerchantClient {
  readonly config: MoovMerchantConfig;
  private readonly token: string;
  private readonly fetchImpl: FetchLike;

  constructor(config: Partial<MoovMerchantConfig> | MoovMerchantConfig = {}, fetchImpl?: FetchLike) {
    // Les surcharges complètent l'environnement ; une configuration complète est validée telle quelle.
    this.config = resolveMerchantConfig(config);
    this.token = buildMerchantToken(this.config.username, this.config.password, this.config.encryptionKey);
    this.fetchImpl = fetchImpl ?? ((input, init) => fetch(input, init));
  }

  get isSandbox(): boolean {
    return this.config.environment === "sandbox";
  }

  /** Demande de paiement USSD : le client confirme avec son PIN sur son téléphone. */
  async pushTransaction(input: PushInput): Promise<MoovMerchantResponse> {
    assertAmount(input.amount);
    return this.call(buildPushTransactionRequest({ token: this.token, ...input }));
  }

  /** Même demande, mais la transaction reste en attente jusqu'à confirmation ultérieure du client (code USSD). */
  async pushWithPendingTransaction(input: PushInput): Promise<MoovMerchantResponse> {
    assertAmount(input.amount);
    return this.call(buildPushWithPendingRequest({ token: this.token, ...input }));
  }

  async getTransactionStatus(referenceId: string): Promise<MoovMerchantResponse> {
    return this.call(buildTransactionStatusRequest(this.token, referenceId));
  }

  /** Transfert depuis le compte marchand vers un compte autorisé. */
  async transferFlooz(input: TransferFloozInput): Promise<MoovMerchantResponse> {
    assertAmount(input.amount);
    return this.call(buildTransferFloozRequest({ token: this.token, ...input }));
  }

  /** Solde du portefeuille principal (walletId 0) d'un abonné. */
  async getBalance(msisdn: string): Promise<MoovMerchantResponse> {
    return this.call(buildGetBalanceRequest(this.token, msisdn));
  }

  /** Statut du compte mobile et informations KYC d'un abonné. */
  async getMobileStatus(msisdn: string): Promise<MoovMerchantResponse> {
    return this.call(buildGetMobileStatusRequest(this.token, msisdn));
  }

  /** Dépôt (cash-in) vers un abonné depuis le compte marchand. */
  async cashIn(input: SubscriberTransactionInput): Promise<MoovMerchantResponse> {
    assertAmount(input.amount);
    return this.call(buildCashInRequest({ token: this.token, ...input }));
  }

  /** Rechargement de crédit téléphonique d'un abonné depuis le compte marchand. */
  async airTime(input: SubscriberTransactionInput): Promise<MoovMerchantResponse> {
    assertAmount(input.amount);
    return this.call(buildAirtimeRequest({ token: this.token, ...input }));
  }

  private async call(body: string): Promise<MoovMerchantResponse> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs);
    let response: Response;
    try {
      response = await this.fetchImpl(this.config.baseUrl, {
        method: "POST",
        headers: { "Content-Type": "application/soap+xml; charset=utf-8", Accept: "text/xml, application/soap+xml" },
        body,
        signal: controller.signal,
        cache: "no-store",
      });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        throw new MoovMerchantError(`Délai dépassé pour ${MOOV_MERCHANT_SERVICE}.`, 504);
      }
      throw new MoovMerchantError(`Connexion impossible à ${MOOV_MERCHANT_SERVICE}.`, 502);
    } finally {
      clearTimeout(timer);
    }

    const text = await response.text().catch(() => "");
    if (response.status >= 400 || isSoapFault(text)) {
      const fault = parseSoapFault(text);
      throw new MoovMerchantError(`[${fault.code}] : ${fault.message}`, response.status >= 400 ? response.status : 502, fault.code);
    }
    try {
      const payload = parseSoapPayload(text);
      return new MoovMerchantResponse(payload.operation, payload.data);
    } catch (error) {
      const detail = error instanceof SoapParseError ? error.message : "réponse illisible";
      throw new MoovMerchantError(`Réponse ${MOOV_MERCHANT_SERVICE} illisible (${detail}).`, 502);
    }
  }
}

/**
 * Vérifie qu'une réponse est un succès (ou une attente si `allowPending`),
 * sinon lève une erreur portant le code et le libellé Moov.
 */
export function assertMerchantSuccess(response: MoovMerchantResponse, options: { allowPending?: boolean } = {}): MoovMerchantResponse {
  if (response.isSuccess) return response;
  if (options.allowPending && response.isPending) return response;
  throw new MoovMerchantStatusError(response);
}
