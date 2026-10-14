/** Montants et dates à la française, comme `web/lib/api-client.ts`. */

function groupThousands(value: number): string {
  // Espace insécable fine, indépendante des données de langue du moteur JavaScript.
  return String(Math.abs(Math.round(value))).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

export function formatXaf(amount: number): string {
  return `${amount < 0 ? "-" : ""}${groupThousands(amount)} FCFA`;
}

const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

export function formatDate(value: string | null | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${hh} h ${mm}`;
}
