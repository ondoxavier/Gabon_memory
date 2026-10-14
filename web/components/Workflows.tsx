"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { ArrowLeft, Check, ChevronDown, ChevronRight, KeyRound, Lock, ShieldEllipsis, Smartphone } from "lucide-react";
import { api } from "../lib/api-client";
import { homeScreenFor, type ScreenRole } from "../lib/screens";
import MoovLogo from "./MoovLogo";

type Notify = (message: string) => void;

const Field = ({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) => (
  <label className="field">
    <span>{label}</span>
    {children}
    {hint && <small>{hint}</small>}
  </label>
);

/**
 * Messages WebAuthn compréhensibles : la bibliothèque remonte des noms
 * d'erreur du navigateur (NotAllowedError…) qui ne disent rien à un client.
 */
function passkeyMessage(cause: unknown, registering: boolean): string {
  const name = cause instanceof Error ? cause.name : "";
  const code = typeof cause === "object" && cause !== null && "code" in cause ? String((cause as { code?: unknown }).code) : "";
  if (code === "ERROR_CEREMONY_ABORTED" || name === "AbortError") return "Vérification annulée. Vous êtes connecté sans passkey.";
  if (name === "NotAllowedError") return "Vérification refusée ou délai dépassé. Vous êtes connecté sans passkey.";
  if (code === "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED" || name === "InvalidStateError") {
    return "Une passkey existe déjà sur cet appareil pour ce compte.";
  }
  if (name === "NotSupportedError") return "Cet appareil ne prend pas en charge les passkeys. Vous êtes connecté sans passkey.";
  if (name === "SecurityError") return "Les passkeys ne sont pas disponibles sur cette adresse. Vous êtes connecté sans passkey.";
  if (cause instanceof Error && /passkey|biométri/i.test(cause.message)) return cause.message;
  return registering
    ? "La passkey n’a pas pu être créée. Vous pourrez réessayer depuis l’écran Sécurité."
    : "La vérification par passkey a échoué. Vous êtes connecté sans passkey.";
}

function webAuthnSupported() {
  return typeof window !== "undefined" && typeof window.PublicKeyCredential !== "undefined";
}

const Steps = ({ current, labels }: { current: number; labels: string[] }) => (
  <div className="stepper">
    {labels.map((label, index) => (
      <div className={index <= current ? "done" : ""} key={label}>
        <i>{index < current ? <Check size={14} /> : index + 1}</i>
        <span>{label}</span>
      </div>
    ))}
  </div>
);

export function AuthWorkflow({ notify }: { notify: Notify }) {
  const searchParams = useSearchParams();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [step, setStep] = useState(0);
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [loading, setLoading] = useState(false);
  /** Passkey jamais imposée : cochée seulement par un choix explicite de l'utilisateur. */
  const [biometrics, setBiometrics] = useState(false);
  /** Code confidentiel facultatif : ouvre l'espace super administrateur (comptes administrateurs). */
  const [adminOpen, setAdminOpen] = useState(false);
  const [adminCode, setAdminCode] = useState("");
  const [superAdmin, setSuperAdmin] = useState(false);
  const [role, setRole] = useState<ScreenRole>("CUSTOMER");
  const validPhone = /^0[1-7]\d{6,7}$/.test(phone.replace(/\s/g, ""));

  useEffect(() => {
    const requested = searchParams.get("mode");
    if (requested === "register" || requested === "login") {
      setMode(requested);
      setStep(0);
    }
  }, [searchParams]);

  const destination = (granted = superAdmin, accountRole = role) => {
    const next = searchParams.get("next");
    if (next && next.startsWith("/") && !next.startsWith("//")) return next;
    return granted ? "/superadmin" : `/${homeScreenFor(accountRole)}`;
  };

  /**
   * Après vérification du code, l'utilisateur passe par l'étape passkey plutôt
   * que d'être redirigé directement : c'est le seul moment du parcours où
   * l'enrôlement biométrique est naturellement proposé.
   */
  const next = async () => {
    if (step === 0) {
      if (!validPhone) return notify("Saisissez un numéro gabonais valide.");
      if (!password.trim()) return notify("Saisissez le mot de passe d’accès.");
    }
    setLoading(true);

    if (step === 0) {
      const result = await api.post<{ provisional?: boolean }>("/api/auth/otp", { phone, password, adminCode: mode === "login" && adminCode.trim() ? adminCode.trim() : undefined });
      setLoading(false);
      if (!result.ok) return notify(result.error);
      notify("Code de vérification demandé.");
      return setStep(1);
    }

    if (step === 1) {
      const result = await api.post<{
        verified: boolean;
        superAdmin?: boolean;
        role?: ScreenRole;
        passkeyRegistered?: boolean;
        passkeyEnrollment?: boolean;
        user?: { displayName?: string };
      }>("/api/auth/otp", {
        phone,
        password,
        adminCode: mode === "login" && adminCode.trim() ? adminCode.trim() : undefined,
        code: otp.replace(/\D/g, ""),
      });
      setLoading(false);
      if (!result.ok || !result.data.verified) return notify(result.ok ? "Code incorrect." : result.error);
      const granted = Boolean(result.data.superAdmin);
      const accountRole = result.data.role ?? "CUSTOMER";
      setSuperAdmin(granted);
      setRole(accountRole);
      notify(granted ? "Accès super administrateur ouvert." : `Bienvenue ${result.data.user?.displayName ?? ""}`.trim());
      // Passkey proposée seulement si elle peut servir : déjà enregistrée pour ce
      // numéro (connexion) ou possible à créer (création de compte), et prise en
      // charge par le navigateur. Sinon, l'utilisateur arrive directement dans son espace.
      const offer = webAuthnSupported() && (mode === "login" ? Boolean(result.data.passkeyRegistered) : Boolean(result.data.passkeyEnrollment));
      if (!offer) {
        window.location.href = destination(granted, accountRole);
        return;
      }
      setBiometrics(false);
      return setStep(2);
    }

    if (step === 2) {
      if (!biometrics) {
        setLoading(false);
        window.location.href = destination();
        return;
      }
      try {
        if (mode === "register") {
          const options = await api.post<{ options: Parameters<typeof startRegistration>[0]["optionsJSON"] }>(
            "/api/webauthn/register/options",
            { phone },
          );
          if (!options.ok) throw new Error(options.error);
          const credential = await startRegistration({ optionsJSON: options.data.options });
          const verification = await api.post("/api/webauthn/register/verify", { phone, response: credential });
          if (!verification.ok) throw new Error(verification.error);
          notify("Passkey créée sur cet appareil.");
        } else {
          const options = await api.post<{ options: Parameters<typeof startAuthentication>[0]["optionsJSON"] }>(
            "/api/webauthn/authenticate/options",
            { phone },
          );
          if (!options.ok) throw new Error(options.error);
          const credential = await startAuthentication({ optionsJSON: options.data.options });
          const verification = await api.post("/api/webauthn/authenticate/verify", { phone, response: credential });
          if (!verification.ok) throw new Error(verification.error);
          notify("Connexion biométrique confirmée.");
        }
      } catch (cause) {
        notify(passkeyMessage(cause, mode === "register"));
      } finally {
        setLoading(false);
      }
      window.location.href = destination();
      return;
    }

    setLoading(false);
  };

  return (
    <div className="workflow narrow">
      <div className="auth-logo-wrap">
        <MoovLogo height={64} plate />
      </div>
      <div className="tabs">
        <button
          className={mode === "login" ? "active" : ""}
          type="button"
          onClick={() => {
            setMode("login");
            setStep(0);
          }}
        >
          Connexion
        </button>
        <button
          className={mode === "register" ? "active" : ""}
          type="button"
          onClick={() => {
            setMode("register");
            setStep(0);
          }}
        >
          Créer un compte
        </button>
      </div>
      <Steps current={step} labels={["Accès", "Vérification", "Sécurité"]} />
      <section className="glass form-card">
        {step === 0 && (
          <>
            <span className="form-icon">
              <Lock />
            </span>
            <h2>{mode === "login" ? "Ravi de vous revoir" : "Rejoignez Moov Assist"}</h2>
            <p>Connexion sécurisée Moov Money.</p>
            <Field label="Numéro de téléphone" hint="Format local : 06 XX XX XX">
              <div className="phone-input">
                <b>+241</b>
                <input
                  inputMode="numeric"
                  autoComplete="tel-national"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value.replace(/[^0-9 ]/g, ""))}
                  placeholder="06 XX XX XX"
                />
              </div>
            </Field>
            <Field label="Mot de passe d’accès" hint="Communiqué avec votre accès à l’environnement de démonstration.">
              <input
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="••••••••"
              />
            </Field>
            {mode === "login" && (
              <div className={`admin-access ${adminOpen ? "open" : ""}`}>
                <button type="button" className="admin-access-toggle" aria-expanded={adminOpen} onClick={() => setAdminOpen(!adminOpen)}>
                  <ShieldEllipsis size={16} />
                  Accès super administrateur
                  <ChevronDown size={15} className="admin-access-chevron" />
                </button>
                {adminOpen && (
                  <Field label="Code confidentiel" hint="Réservé aux comptes administrateurs. Laissez vide pour une connexion ordinaire.">
                    <input
                      type="password"
                      autoComplete="off"
                      value={adminCode}
                      onChange={(event) => setAdminCode(event.target.value)}
                      placeholder="••••••"
                    />
                  </Field>
                )}
              </div>
            )}
          </>
        )}

        {step === 1 && (
          <>
            <span className="form-icon">
              <Smartphone />
            </span>
            <h2>Confirmez votre numéro</h2>
            <p>Saisissez le code de vérification associé à votre accès.</p>
            <Field label="Code de vérification">
              <input
                className="otp"
                inputMode="numeric"
                maxLength={11}
                value={otp}
                onChange={(event) => setOtp(event.target.value.replace(/[^\d ]/g, ""))}
                placeholder="••• ••• •••"
                autoComplete="one-time-code"
              />
            </Field>
          </>
        )}

        {step === 2 && (
          <>
            <span className="form-icon">
              <KeyRound />
            </span>
            <h2>{mode === "login" ? "Confirmer avec votre passkey ?" : "Sécuriser cet appareil ?"}</h2>
            <p>
              {mode === "login"
                ? "Une passkey est enregistrée pour ce numéro. Vous pouvez l’utiliser maintenant, ou continuer sans elle : vous êtes déjà connecté."
                : "Vous pouvez créer une passkey sur cet appareil, ou le faire plus tard depuis l’écran Sécurité."}{" "}
              L’empreinte ou la reconnaissance faciale reste dans votre téléphone : Moov Assist ne reçoit qu’une preuve cryptographique. Sans
              passkey, vos paiements sont confirmés par code.
            </p>
            <label className="check">
              <input type="checkbox" checked={biometrics} onChange={(event) => setBiometrics(event.target.checked)} />{" "}
              {mode === "login" ? "Utiliser ma passkey" : "Créer une passkey sur cet appareil"}
            </label>
          </>
        )}

        <div className="form-actions">
          {step > 0 && step < 2 && (
            <button className="secondary" type="button" onClick={() => setStep(step - 1)}>
              <ArrowLeft size={17} /> Retour
            </button>
          )}
          <button className="primary" type="button" disabled={loading} onClick={next}>
            {loading ? "Vérification…" : step === 2 ? (biometrics ? "Activer et continuer" : "Continuer sans passkey") : "Continuer"}
            <ChevronRight size={17} />
          </button>
        </div>
      </section>
    </div>
  );
}
