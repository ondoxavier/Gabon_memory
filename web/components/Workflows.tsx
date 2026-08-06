"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { ArrowLeft, Check, ChevronRight, KeyRound, Phone, Smartphone } from "lucide-react";
import { api } from "../lib/api-client";
import MoovLogo from "./MoovLogo";

type Notify = (message: string) => void;

const Field = ({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) => (
  <label className="field">
    <span>{label}</span>
    {children}
    {hint && <small>{hint}</small>}
  </label>
);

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
  const [otp, setOtp] = useState("");
  const [loading, setLoading] = useState(false);
  const [biometrics, setBiometrics] = useState(true);
  const validPhone = /^0[1-7]\d{6,7}$/.test(phone.replace(/\s/g, ""));

  useEffect(() => {
    const requested = searchParams.get("mode");
    if (requested === "register" || requested === "login") {
      setMode(requested);
      setStep(0);
    }
  }, [searchParams]);

  const destination = () => {
    const next = searchParams.get("next");
    return next && next.startsWith("/") ? next : "/assistant";
  };

  /**
   * Après vérification du code, l'utilisateur passe par l'étape passkey plutôt
   * que d'être redirigé directement : c'est le seul moment du parcours où
   * l'enrôlement biométrique est naturellement proposé.
   */
  const next = async () => {
    if (step === 0 && !validPhone) return notify("Saisissez un numéro gabonais valide.");
    setLoading(true);

    if (step === 0) {
      const result = await api.post<{ hint?: string }>("/api/auth/otp", { phone });
      setLoading(false);
      if (!result.ok) return notify(result.error);
      if (result.data.hint) notify(result.data.hint);
      return setStep(1);
    }

    if (step === 1) {
      const result = await api.post<{ verified: boolean; user?: { displayName?: string } }>("/api/auth/otp", { phone, code: otp });
      setLoading(false);
      if (!result.ok || !result.data.verified) return notify(result.ok ? "Code incorrect." : result.error);
      notify(`Bienvenue ${result.data.user?.displayName ?? ""}`.trim());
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
          const options = await api.post<{ options: Parameters<typeof startRegistration>[0]["optionsJSON"] }>("/api/webauthn/register/options", { phone });
          if (!options.ok) throw new Error(options.error);
          const credential = await startRegistration({ optionsJSON: options.data.options });
          const verification = await api.post("/api/webauthn/register/verify", { phone, response: credential });
          if (!verification.ok) throw new Error(verification.error);
          notify("Passkey créée sur cet appareil.");
        } else {
          const options = await api.post<{ options: Parameters<typeof startAuthentication>[0]["optionsJSON"] }>("/api/webauthn/authenticate/options", { phone });
          if (!options.ok) throw new Error(options.error);
          const credential = await startAuthentication({ optionsJSON: options.data.options });
          const verification = await api.post("/api/webauthn/authenticate/verify", { phone, response: credential });
          if (!verification.ok) throw new Error(verification.error);
          notify("Connexion biométrique confirmée.");
        }
      } catch (cause) {
        notify(cause instanceof Error ? cause.message : "La vérification biométrique a échoué.");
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
      <Steps current={step} labels={["Téléphone", "Vérification", "Sécurité"]} />
      <section className="glass form-card">
        {step === 0 && (
          <>
            <span className="form-icon">
              <Phone />
            </span>
            <h2>{mode === "login" ? "Ravi de vous revoir" : "Rejoignez Moov Assist"}</h2>
            <p>Comptes de démonstration Gabon Telecom — Moov Africa.</p>
            <Field label="Numéro de téléphone" hint="06123456 Jean Direl · 06123457 Christian BEYEME · 06123458 Xavier Ondo">
              <div className="phone-input">
                <b>+241</b>
                <input
                  inputMode="numeric"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value.replace(/[^0-9 ]/g, ""))}
                  placeholder="06 12 34 56"
                />
              </div>
            </Field>
          </>
        )}

        {step === 1 && (
          <>
            <span className="form-icon">
              <Smartphone />
            </span>
            <h2>Confirmez votre numéro</h2>
            <p>Un code à six chiffres a été envoyé au +241 {phone}.</p>
            <Field label="Code de vérification" hint="Code de démonstration : 123456">
              <input className="otp" inputMode="numeric" maxLength={6} value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, ""))} placeholder="••••••" />
            </Field>
          </>
        )}

        {step === 2 && (
          <>
            <span className="form-icon">
              <KeyRound />
            </span>
            <h2>{mode === "login" ? "Confirmez avec votre passkey" : "Sécurisez cet appareil"}</h2>
            <p>
              L’empreinte ou Face ID reste dans votre téléphone : Moov Assist ne reçoit qu’une preuve cryptographique. Sans passkey, vos
              paiements sont confirmés par code.
            </p>
            <label className="check">
              <input type="checkbox" checked={biometrics} onChange={(event) => setBiometrics(event.target.checked)} /> Utiliser la biométrie
              sécurisée de cet appareil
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
