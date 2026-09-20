/**
 * Codes de statut renvoyés par l'API marchand Moov Money.
 * Source : table `status.php` du SDK PHP de référence (libellés d'origine en
 * anglais, conservés dans `description`) ; `label` en est la traduction pour
 * l'affichage usager.
 */

export const MOOV_STATUS_OK = 0;
export const MOOV_STATUS_PENDING = 100;

export type MoovStatusEntry = { code: number; description: string; label: string };

export const MOOV_STATUS_CODES: Record<string, MoovStatusEntry> = {
  "0": { code: 0, description: "Transaction Completed", label: "Transaction effectuée." },
  "1": { code: 1, description: "Not allowed on the method transaction", label: "Méthode de transaction non autorisée." },
  "2": { code: 2, description: "Not allowed on the transaction", label: "Transaction non autorisée." },
  "3": { code: 3, description: "Number is not valid", label: "Numéro invalide." },
  "4": { code: 4, description: "The user does not have permission to perform this action", label: "Le compte n'est pas habilité à effectuer cette opération." },
  "6": { code: 6, description: "Destination is not allowed to receive a transfer", label: "Le destinataire ne peut pas recevoir de transfert." },
  "7": { code: 7, description: "Destination is locked", label: "Le compte du destinataire est verrouillé." },
  "8": { code: 8, description: "Your balance is insufficient to complete this transaction. Please fund your account.", label: "Solde insuffisant pour cette opération. Veuillez approvisionner le compte." },
  "9": { code: 9, description: "Destination is inactive", label: "Le compte du destinataire est inactif." },
  "10": { code: 10, description: "Funds is insufficient", label: "Fonds insuffisants." },
  "11": { code: 11, description: "Cannot send on the above amount", label: "Montant supérieur au maximum autorisé." },
  "12": { code: 12, description: "Cannot send on the below amount", label: "Montant inférieur au minimum autorisé." },
  "13": { code: 13, description: "Already reached the maximum amount per day", label: "Plafond journalier de montant atteint." },
  "14": { code: 14, description: "Already reached the maximum amount per month", label: "Plafond mensuel de montant atteint." },
  "15": { code: 15, description: "Already reached the maximum daily transactions", label: "Nombre maximal de transactions journalières atteint." },
  "16": { code: 16, description: "Already reached the maximum monthly transactions", label: "Nombre maximal de transactions mensuelles atteint." },
  "17": { code: 17, description: "Destination cannot receive on the below amount", label: "Le destinataire ne peut pas recevoir un montant aussi faible." },
  "18": { code: 18, description: "Destination cannot receive; reached the maximum balance", label: "Le destinataire a atteint son solde maximal." },
  "19": { code: 19, description: "Sender reached the maximum daily transaction", label: "L'émetteur a atteint son maximum de transactions journalières." },
  "20": { code: 20, description: "Sender reached the maximum monthly transaction", label: "L'émetteur a atteint son maximum de transactions mensuelles." },
  "91": { code: 91, description: "Parameters not complete", label: "Paramètres incomplets." },
  "92": { code: 92, description: "Exception on USSD PUSH Timeout in USSD PUSH/ Cancel in USSD PUSH", label: "Demande USSD expirée ou annulée par le client." },
  "94": { code: 94, description: "Transaction does not exist", label: "Transaction introuvable." },
  "95": { code: 95, description: "Transaction failed due to error", label: "Transaction échouée à la suite d'une erreur." },
  "98": { code: 98, description: "Invalid Credentials", label: "Identifiants marchands invalides." },
  "99": { code: 99, description: "Interface Internal error/Database connection error", label: "Erreur interne de l'interface opérateur." },
  "100": { code: 100, description: "In pending state", label: "Transaction en attente de confirmation." },
  "-1": { code: -1, description: "Interface Internal error/Database connection error", label: "Erreur interne de l'interface opérateur." },
  "555": { code: 555, description: "Not Registered: Destination Subscriber is not registered on Moov Money", label: "Le destinataire n'est pas inscrit à Moov Money." },
};

export function describeMoovStatus(code: number | string | null | undefined): MoovStatusEntry | undefined {
  if (code === null || code === undefined || code === "") return undefined;
  return MOOV_STATUS_CODES[String(Number(code))];
}

/** Libellé long (anglais, tel que documenté par Moov) ; chaîne vide si le code est inconnu, comme dans le SDK. */
export function moovStatusLongDescription(code: number | string | null | undefined): string {
  return describeMoovStatus(code)?.description ?? "";
}

/** Libellé usager en français ; repli neutre si le code est inconnu. */
export function moovStatusLabel(code: number | string | null | undefined): string {
  return describeMoovStatus(code)?.label ?? `Statut opérateur inconnu (${code ?? "vide"}).`;
}

/** Codes qui traduisent un refus métier (et non une panne) : restitués en 422 côté HTTP. */
export function isBusinessRefusal(code: number): boolean {
  return code !== MOOV_STATUS_OK && code !== MOOV_STATUS_PENDING && code !== 99 && code !== -1 && code !== 98;
}
