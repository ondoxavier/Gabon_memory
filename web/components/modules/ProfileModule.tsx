"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Check, MessageSquareText, Mic } from "lucide-react";
import { api } from "../../lib/api-client";
import { CHANNELS, CHANNEL_LABELS, LOCALES, LOCALE_LABELS } from "../../lib/schemas/account";
import SandboxBadge from "../SandboxBadge";
import { ErrorState, LoadingState } from "../StateViews";

type Notify = (message: string) => void;

type Profile = {
  phone: string;
  displayName: string | null;
  locale: string;
  preferredChannel: string;
  role: string;
  simulated?: boolean;
};

export default function ProfileModule({ notify, initials, onProfileChange }: { notify: Notify; initials: string; onProfileChange?: (profile: Profile) => void }) {
  const [profile, setProfile] = useState<Profile>();
  const [displayName, setDisplayName] = useState("");
  const [locale, setLocale] = useState<string>("fr");
  const [channel, setChannel] = useState<string>("voice");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    const result = await api.get<Profile>("/api/profile");
    if (result.ok) {
      setProfile(result.data);
      setDisplayName(result.data.displayName ?? "");
      setLocale(result.data.locale ?? "fr");
      setChannel(result.data.preferredChannel ?? "voice");
      setError(undefined);
    } else {
      setError(result.error);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const dirty = profile ? displayName !== (profile.displayName ?? "") || locale !== profile.locale || channel !== profile.preferredChannel : false;

  const save = async () => {
    setSaving(true);
    const result = await api.patch<Profile>("/api/profile", { displayName, locale, preferredChannel: channel });
    setSaving(false);
    if (!result.ok) return notify(result.error);
    setProfile(result.data);
    onProfileChange?.(result.data);
    notify("Préférences enregistrées.");
  };

  if (loading) return <LoadingState label="Chargement de votre profil…" />;
  if (!profile) return <ErrorState message={error ?? "Profil indisponible."} onRetry={load} />;

  return (
    <div className="workflow narrow">
      {profile.simulated && <SandboxBadge detail="profil de démonstration, non relié à la base Moov Assist." />}
      <div className="profile-head">
        <div className="avatar big">{initials}</div>
        <div>
          <h2>{profile.displayName || "Usager Moov"}</h2>
          <p>Compte Moov · +241 {profile.phone}</p>
        </div>
      </div>

      <section className="glass form-card">
        <h3>Vos informations</h3>
        <label className="field">
          <span>Nom affiché</span>
          <input value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="Prénom et nom" />
        </label>

        <fieldset className="choice-group">
          <legend>Langue de l’assistant</legend>
          {LOCALES.map((entry) => (
            <label key={entry} className={locale === entry ? "choice active" : "choice"}>
              <input type="radio" name="locale" value={entry} checked={locale === entry} onChange={() => setLocale(entry)} />
              <b>{LOCALE_LABELS[entry]}</b>
            </label>
          ))}
          <p className="muted">Le fang est disponible en preuve de concept (corpus validé). Yipunu, ikota et myènè : bientôt.</p>
        </fieldset>

        <fieldset className="choice-group">
          <legend>Mode de conversation par défaut</legend>
          {CHANNELS.map((entry) => (
            <label key={entry} className={channel === entry ? "choice active" : "choice"}>
              <input type="radio" name="channel" value={entry} checked={channel === entry} onChange={() => setChannel(entry)} />
              {entry === "voice" ? <Mic size={16} /> : <MessageSquareText size={16} />}
              <b>{CHANNEL_LABELS[entry]}</b>
            </label>
          ))}
        </fieldset>

        <button className="primary full" type="button" disabled={!dirty || saving} onClick={save}>
          <Check size={16} /> {saving ? "Enregistrement…" : "Enregistrer les préférences"}
        </button>
      </section>

      <section className="glass">
        <div className="setting">
          <div>
            <b>Parler à Ayem</b>
            <small>Vos préférences sont appliquées immédiatement à l’assistant.</small>
          </div>
          <Link href="/assistant">Ouvrir</Link>
        </div>
        <div className="setting">
          <div>
            <b>Sécurité du compte</b>
            <small>Passkeys, appareils de confiance et score de sécurité.</small>
          </div>
          <Link href="/security">Gérer</Link>
        </div>
      </section>
    </div>
  );
}
