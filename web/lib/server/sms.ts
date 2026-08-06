import { apiFetch } from "./http";
import { liveEndpoint, liveHeaders, requireMode } from "./providers";

const DOMAIN = "sms" as const;

export async function sendOtp(phone: string, code: string) {
  const mode = requireMode(DOMAIN);
  if (mode === "sandbox") {
    // Le code n'est jamais journalisé : les comptes de démonstration utilisent un OTP fixe documenté.
    return { accepted: true, simulated: true };
  }
  return apiFetch<{ accepted: boolean }>("SMS", liveEndpoint(DOMAIN, "/messages"), {
    method: "POST",
    headers: liveHeaders(DOMAIN),
    body: JSON.stringify({ to: `+241${phone.replace(/^0/, "")}`, message: `Votre code Moov Assist est ${code}. Il expire dans 5 minutes.` }),
  });
}
