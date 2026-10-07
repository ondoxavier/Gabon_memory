"use client";

import { useCallback, useEffect, useState } from "react";
import { startRegistration } from "@simplewebauthn/browser";
import Link from "next/link";
import { Check, Fingerprint, ShieldCheck, Trash2 } from "lucide-react";
import { api, formatDateTime, formatRelative } from "../../lib/api-client";
import SandboxBadge from "../SandboxBadge";
import { ErrorState, LoadingState } from "../StateViews";

type Notify = (message: string) => void;

type Factor = { id: string; label: string; detail: string; satisfied: boolean; weight: number; action?: string };
type Device = { id: string; label: string; deviceType: string; backedUp: boolean; createdAt: string; lastUsedAt: string | null };
type SecurityEvent = { action: string; outcome: string; createdAt: string };
type Overview = { score: number; factors: Factor[]; devices: Device[]; events: SecurityEvent[]; simulated: boolean };

const ACTION_LABELS: Record<string, string> = {
  "webauthn.register": "Passkey enrôlée",
  "webauthn.authenticate": "Connexion biométrique",
  "webauthn.revoke": "Appareil révoqué",
  "profile.update": "Profil mis à jour",
  "kyc.submit": "Dossier d’identité déposé",
  "kyc.review": "Dossier d’identité revu",
};

function scoreTone(score: number) {
  if (score >= 85) return { label: "Excellent", className: "good" };
  if (score >= 65) return { label: "Correct", className: "" };
  return { label: "À renforcer", className: "warning" };
}

export default function SecurityModule({ notify, phone }: { notify: Notify; phone: string }) {
  const [overview, setOverview] = useState<Overview>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirmingId, setConfirmingId] = useState<string>();
  const [revokingId, setRevokingId] = useState<string>();

  const load = useCallback(async () => {
    setLoading(true);
    const result = await api.get<Overview>("/api/security/overview");
    if (result.ok) {
      setOverview(result.data);
      setError(undefined);
    } else {
      setError(result.error);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const enrollPasskey = async () => {
    setBusy(true);
    try {
      const options = await api.post<{ options: Parameters<typeof startRegistration>[0]["optionsJSON"] }>("/api/webauthn/register/options", { phone });
      if (!options.ok) throw new Error(options.error);
      const credential = await startRegistration({ optionsJSON: options.data.options });
      const verification = await api.post("/api/webauthn/register/verify", { phone, response: credential });
      if (!verification.ok) throw new Error(verification.error);
      notify("Passkey enrôlée sur cet appareil.");
      await load();
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "L’enrôlement de la passkey a échoué.");
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (credentialId: string) => {
    if (revokingId) return;
    setRevokingId(credentialId);
    const result = await api.del("/api/security/devices", { credentialId });
    setRevokingId(undefined);
    setConfirmingId(undefined);
    if (!result.ok) return notify(result.error);
    notify("Appareil révoqué.");
    void load();
  };

  if (loading) return <LoadingState label="Analyse de votre niveau de sécurité…" />;
  if (!overview) return <ErrorState message={error ?? "Centre de sécurité indisponible."} onRetry={load} />;

  const tone = scoreTone(overview.score);

  return (
    <>
      {overview.simulated && <SandboxBadge detail="les passkeys nécessitent une base de données pour être conservées." />}
      <div className="hero compact">
        <span className="orb">
          <ShieldCheck />
        </span>
        <div>
          <p className="eyebrow">CENTRE DE SÉCURITÉ</p>
          <h2>Score de sécurité : {overview.score}/100</h2>
          <p>Le score reflète les protections réellement actives sur votre compte.</p>
        </div>
      </div>

      <div className="stats">
        <section className="glass">
          <small>Score de sécurité</small>
          <strong>{overview.score}/100</strong>
          <span className={tone.className}>{tone.label}</span>
        </section>
        <section className="glass">
          <small>Passkeys actives</small>
          <strong>{overview.devices.length}</strong>
          <span className={overview.devices.length ? "good" : "warning"}>{overview.devices.length ? "Vérifiées" : "Aucune"}</span>
        </section>
        <section className="glass">
          <small>Protection</small>
          <strong>WebAuthn</strong>
          <span>Biométrie locale</span>
        </section>
      </div>

      <section className="glass">
        <div className="section-title">
          <h3>Renforcer votre compte</h3>
          <span>
            {overview.factors.filter((factor) => factor.satisfied).length} / {overview.factors.length} protections actives
          </span>
        </div>
        {overview.factors.map((factor) => (
          <div className="row" key={factor.id}>
            <div>
              <b>
                {factor.satisfied ? <Check size={15} className="inline-check" /> : null} {factor.label}
              </b>
              <small>{factor.detail}</small>
            </div>
            {factor.action === "enroll-passkey" && (
              <button type="button" className="secondary" disabled={busy} onClick={enrollPasskey}>
                <Fingerprint size={16} /> {busy ? "En cours…" : "Enrôler"}
              </button>
            )}
            {factor.action === "start-kyc" && (
              <Link className="secondary" href="/kyc">
                Vérifier
              </Link>
            )}
            {factor.action === "open-support" && (
              <Link className="secondary" href="/support">
                Assistance
              </Link>
            )}
            {!factor.action && <span className="pill good">+{factor.weight}</span>}
          </div>
        ))}
      </section>

      <section className="glass">
        <div className="section-title">
          <h3>Appareils de confiance</h3>
          <button type="button" className="secondary" disabled={busy} onClick={enrollPasskey}>
            <Fingerprint size={16} /> Ajouter cet appareil
          </button>
        </div>
        {overview.devices.length === 0 ? (
          <p className="muted">Aucune passkey enrôlée. Vos paiements sont confirmés par code tant qu’aucun appareil n’est associé.</p>
        ) : (
          overview.devices.map((device) => (
            <div className="row" key={device.id}>
              <div>
                <b>{device.label}</b>
                <small>
                  Ajouté le {formatDateTime(device.createdAt)} · {device.lastUsedAt ? `dernière utilisation ${formatRelative(device.lastUsedAt)}` : "jamais utilisée"}
                </small>
              </div>
              <div className="row-actions">
                <span className="pill">{device.backedUp ? "Synchronisée" : "Cet appareil"}</span>
                {confirmingId === device.id ? (
                  <>
                    <button
                      type="button"
                      className="secondary"
                      disabled={revokingId === device.id}
                      onClick={() => setConfirmingId(undefined)}
                    >
                      Annuler
                    </button>
                    <button
                      type="button"
                      className="secondary danger"
                      disabled={revokingId === device.id}
                      onClick={() => revoke(device.id)}
                    >
                      {revokingId === device.id ? "Révocation…" : "Confirmer la révocation"}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={`Révoquer ${device.label}`}
                    disabled={!!revokingId}
                    onClick={() => setConfirmingId(device.id)}
                  >
                    <Trash2 size={16} />
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </section>

      {overview.events.length > 0 && (
        <section className="glass">
          <div className="section-title">
            <h3>Activité de sécurité récente</h3>
          </div>
          {overview.events.map((event, index) => (
            <div className="row" key={`${event.action}-${index}`}>
              <div>
                <b>{ACTION_LABELS[event.action] ?? event.action}</b>
                <small>{formatDateTime(event.createdAt)}</small>
              </div>
              <span className={`pill ${event.outcome === "success" ? "good" : "warning"}`}>{event.outcome}</span>
            </div>
          ))}
        </section>
      )}
    </>
  );
}
