import { Contact, requestPermissionsAsync } from "expo-contacts";
import { isGabonPhone, normalizePhone } from "./operations";

export type PickedContact = { name: string; phone: string };

/**
 * Sélecteur natif de contacts : la personne choisit un seul contact ; seuls son nom et
 * son numéro gabonais servent, sur l'appareil. Rien d'autre du répertoire ne sort
 * (RGPD : minimisation des données).
 */
export async function pickContact(): Promise<PickedContact | { error: string } | null> {
  const contact = await Contact.presentPicker();
  if (!contact) return null;
  const read = async () => {
    const [name, phones] = await Promise.all([contact.getFullName().catch(() => ""), contact.getPhones()]);
    return { name: name || "", phones };
  };
  let details: Awaited<ReturnType<typeof read>>;
  try {
    details = await read();
  } catch {
    // Certains Android exigent l'autorisation de lecture même pour le contact choisi.
    const permission = await requestPermissionsAsync();
    if (!permission.granted) return { error: "Autorisez l’accès aux contacts pour choisir un bénéficiaire." };
    details = await read();
  }
  const phone = details.phones.map((p) => normalizePhone(p.number ?? "")).find(isGabonPhone);
  if (!phone) return { error: `${details.name || "Ce contact"} n’a pas de numéro gabonais.` };
  return { name: details.name, phone };
}
