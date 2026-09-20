import { MOOV_STATUS_OK, MOOV_STATUS_PENDING, moovStatusLabel, moovStatusLongDescription } from "./status";

/** Champs du retour `transferFlooz` (`TransferFloozResponse` dans le SDK). */
export type TransferFloozResult = {
  transactionId: string | null;
  senderKeyCost: number;
  senderBonus: number;
  senderBalanceBefore: number;
  senderBalanceAfter: number;
};

/** Champs KYC du retour `getMobileAccountStatus` (`GetMobileStatusResponse`). */
export type MobileStatusResult = {
  accountType: string | null;
  allowedTransfer: number;
  city: string | null;
  dateOfBirth: string | null;
  firstName: string | null;
  lastName: string | null;
  secondName: string | null;
  msisdn: string | null;
  region: string | null;
  street: string | null;
  subscriberStatus: string | null;
};

/**
 * Enveloppe uniforme des réponses de l'API marchand (`MoovMoneyApiResponse`).
 * Toutes les valeurs sont conservées telles que renvoyées, en chaînes ; les
 * accesseurs typés convertissent à la demande.
 */
export class MoovMerchantResponse {
  constructor(
    public readonly operation: string,
    private readonly data: Record<string, string>,
  ) {}

  get(key: string): string | null {
    const value = this.data[key.toLowerCase()];
    return value === undefined ? null : value;
  }

  private int(key: string): number {
    const value = this.get(key);
    const parsed = value === null || value === "" ? 0 : Number.parseInt(value, 10);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  /** Code de statut Moov ; `0` = succès, `100` = en attente. */
  get statusCode(): number {
    return this.int("status");
  }

  get referenceId(): string | null {
    return this.get("referenceid");
  }

  get description(): string | null {
    return this.get("description");
  }

  /** Identifiant de transaction Moov (`transid`) renvoyé par les push, cash-in et airtime. */
  get transactionData(): string | null {
    return this.get("transid");
  }

  get message(): string | null {
    return this.get("message");
  }

  /** Libellé long documenté par Moov pour le code de statut (anglais). */
  get longDescription(): string {
    return moovStatusLongDescription(this.statusCode);
  }

  /** Libellé usager en français du code de statut. */
  get label(): string {
    return moovStatusLabel(this.statusCode);
  }

  get isSuccess(): boolean {
    return this.statusCode === MOOV_STATUS_OK;
  }

  get isPending(): boolean {
    return this.statusCode === MOOV_STATUS_PENDING;
  }

  toObject(): Record<string, string> {
    return { ...this.data };
  }

  balance(): number {
    return this.int("balance");
  }

  transferFlooz(): TransferFloozResult {
    return {
      transactionId: this.get("transactionid"),
      senderKeyCost: this.int("senderkeycost"),
      senderBonus: this.int("senderbonus"),
      senderBalanceBefore: this.int("senderbalancebefore"),
      senderBalanceAfter: this.int("senderbalanceafter"),
    };
  }

  mobileStatus(): MobileStatusResult {
    return {
      accountType: this.get("accounttype"),
      allowedTransfer: this.int("allowedtransfer"),
      city: this.get("city"),
      dateOfBirth: this.get("dateofbirth"),
      firstName: this.get("firstname"),
      lastName: this.get("lastname"),
      secondName: this.get("secondname"),
      msisdn: this.get("msisdn"),
      region: this.get("region"),
      street: this.get("street"),
      subscriberStatus: this.get("subscriberstatus"),
    };
  }
}
