"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity, ArrowDown, ArrowUp, Boxes, Gauge, History, RefreshCw, RotateCcw, Save, Search, SlidersHorizontal, Timer, Zap,
} from "lucide-react";
import { api, formatDateTime, formatRelative } from "../../lib/api-client";
import { EmptyState, ErrorState, LoadingState } from "../StateViews";

type Notify = (message: string) => void;

type Setting = {
  key: string;
  label: string;
  group: "voix" | "llm" | "modeles";
  kind: "choice" | "order" | "model" | "number" | "bool";
  help: string;
  options: { value: string; label: string }[];
  provider: string;
  min: number | null;
  max: number | null;
  value: string;
  baseline: string;
  overridden: boolean;
};

type HistoryEntry = { at: string; key: string; from: string; to: string; reset: boolean; actor: string };

type UsageKind = "llm" | "stt" | "tts" | "live";
type UsageStats = { calls: number; failures: number; seconds: number };
type UsageByKind = Partial<Record<UsageKind, Record<string, UsageStats>>>;
type UsageDay = { day: string; client: UsageByKind; test: UsageByKind; client_calls: number; test_calls: number; test_cache_hits: number };
type Usage = { today: string; test_budget: number; test_budget_left: number; test_cache_entries: number; days: UsageDay[] };

type Overview = {
  effective: { voice_mode: string; live_providers: string[]; llm_providers: string[]; stt_order: string[] };
  settings: Setting[];
  history: HistoryEntry[];
  cooldowns: { live: string[]; voice: string[] };
  /** Consommation des fournisseurs payants, clients et contrôles automatiques séparés. */
  usage?: Usage;
};

type Family = { family: string; count: number; capabilities: string[]; models: string[] };
type Balance = { unit: string; total: number; used: number; remaining: number; reset_at?: string | null; error?: string };

type Provider = {
  name: string;
  label: string;
  roles: string[];
  configured: boolean;
  status: string;
  error?: string;
  model_count?: number;
  families?: Family[];
  balance?: Balance | null;
  plan?: string;
  subscription_status?: string;
  keys?: { variable: string; status: string; models?: number; error?: string }[];
};

type Probe = {
  name: string;
  model: string;
  status: string;
  error?: string;
  note?: string;
  latency_ms?: number;
  limits?: Record<string, string>;
  keys?: { variable: string; status: string; error?: string }[];
};

const STATUS: Record<string, { label: string; tone: "good" | "warning" | "bad" | "muted" }> = {
  ok: { label: "Opérationnel", tone: "good" },
  warning: { label: "À surveiller", tone: "warning" },
  absent: { label: "Non configuré", tone: "muted" },
  error: { label: "Erreur", tone: "bad" },
  credit_exhausted: { label: "Crédit épuisé", tone: "bad" },
  daily_quota: { label: "Quota du jour atteint", tone: "warning" },
  rate_limited: { label: "Limite de débit atteinte", tone: "warning" },
  invalid_key: { label: "Clé refusée", tone: "bad" },
  model_unknown: { label: "Modèle indisponible", tone: "warning" },
  provider_down: { label: "Fournisseur en panne", tone: "bad" },
};

const ROLE_LABELS: Record<string, string> = {
  llm: "Texte",
  live: "Live",
  stt: "Transcription",
  tts: "Synthèse",
  faq_audio: "FAQ audio",
};

const GROUPS: { id: Setting["group"]; title: string; detail: string }[] = [
  { id: "voix", title: "Voix et mode de conversation", detail: "Mode par défaut, fournisseurs du Live, transcription, voix d’Ayem" },
  { id: "llm", title: "Modèles de langage", detail: "Rotation, fournisseur prioritaire, budget et délai" },
  { id: "modeles", title: "Modèle retenu par fournisseur", detail: "Proposés à partir de l’inventaire de chaque clé" },
];

/** Libellé lisible d'un en-tête de quota (`x-ratelimit-remaining-requests` → « Requêtes restantes »). */
function limitLabel(header: string) {
  const h = header.replace(/^x-ratelimit-|^anthropic-ratelimit-/, "");
  const what = h.includes("token") ? "jetons" : "requêtes";
  const period = h.includes("day") ? " / jour" : h.includes("minute") ? " / minute" : "";
  if (h.startsWith("remaining") || h.endsWith("remaining")) return `${what[0].toUpperCase()}${what.slice(1)} restants${period}`;
  if (h.startsWith("limit") || h.endsWith("limit")) return `Plafond ${what}${period}`;
  if (h.startsWith("reset")) return `Remise à zéro (${what})`;
  return h;
}

const KIND_LABELS: Record<UsageKind, string> = { llm: "Texte", stt: "Transcription", tts: "Synthèse", live: "Sessions Live" };
const cell = { padding: "6px 10px", textAlign: "left" as const, borderBottom: "1px solid var(--line)" };

/** Consommation du jour (UTC) : appels payants des clients et des tests de voix, plafond et cache des tests. */
function UsagePanel({ usage }: { usage?: Usage }) {
  if (!usage) return null;
  const day = usage.days.find((d) => d.day === usage.today);
  const rows: { kind: UsageKind; name: string; client?: UsageStats; test?: UsageStats }[] = [];
  for (const kind of Object.keys(KIND_LABELS) as UsageKind[]) {
    const names = new Set([...Object.keys(day?.client[kind] ?? {}), ...Object.keys(day?.test[kind] ?? {})]);
    for (const name of [...names].sort()) rows.push({ kind, name, client: day?.client[kind]?.[name], test: day?.test[kind]?.[name] });
  }
  const used = usage.test_budget - usage.test_budget_left;
  const show = (s?: UsageStats) => (s ? `${s.calls}${s.failures ? ` (${s.failures} en échec)` : ""}` : "—");
  return (
    <section className="glass sa-section">
      <div className="section-title">
        <h3>
          <Activity size={17} /> Consommation du jour
        </h3>
      </div>
      <p className="sa-note">
        Tests de voix : {used} / {usage.test_budget} appels payants aujourd’hui (UTC)
        {usage.test_budget_left === 0 ? " : plafond atteint, les contrôles automatiques attendent demain." : "."}{" "}
        {day?.test_cache_hits ?? 0} réponse(s) des tests servie(s) depuis le cache, sans consommation. Clients :{" "}
        {day?.client_calls ?? 0} appel(s) payant(s). Plafond réglable ci-dessous (« Voix et mode de conversation »).
      </p>
      {rows.length === 0 ? (
        <EmptyState title="Aucun appel payant aujourd’hui" detail="Les compteurs repartent à zéro à chaque redéploiement de l’API." />
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <thead>
              <tr>
                <th style={cell}>Usage</th>
                <th style={cell}>Fournisseur</th>
                <th style={cell}>Clients</th>
                <th style={cell}>Tests</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.kind}-${r.name}`}>
                  <td style={cell}>{KIND_LABELS[r.kind]}</td>
                  <td style={cell}>{r.name}</td>
                  <td style={cell}>{show(r.client)}</td>
                  <td style={cell}>{show(r.test)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function StatusPill({ status }: { status: string }) {
  const s = STATUS[status] ?? { label: status, tone: "muted" as const };
  return <span className={`sa-pill sa-${s.tone}`}>{s.label}</span>;
}

function formatAmount(balance: Balance) {
  const n = (v: number) => v.toLocaleString("fr-FR", { maximumFractionDigits: 2 });
  return balance.unit === "USD" ? `${n(balance.remaining)} $ US` : `${n(balance.remaining)} ${balance.unit}`;
}

export default function SuperAdminModule({ notify, allowed }: { notify: Notify; allowed: boolean }) {
  const [overview, setOverview] = useState<Overview>();
  const [providers, setProviders] = useState<Provider[]>();
  const [checkedAt, setCheckedAt] = useState<string>();
  const [probes, setProbes] = useState<Record<string, Probe>>({});
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [probing, setProbing] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [openProvider, setOpenProvider] = useState<string>();
  const [search, setSearch] = useState("");
  /**
   * Retour affiché dans l'écran : le bandeau global (`notify`) réécrit tout message
   * citant un fournisseur ou un quota en « conversation vocale indisponible ».
   */
  const [flash, setFlash] = useState<{ tone: "good" | "bad"; text: string }>();
  const report = useCallback((tone: "good" | "bad", text: string) => setFlash({ tone, text }), []);

  const loadOverview = useCallback(async () => {
    const result = await api.get<Overview>("/api/superadmin/overview");
    if (result.ok) {
      setOverview(result.data);
      setError(undefined);
    } else setError(result.error);
    return result.ok;
  }, []);

  const loadProviders = useCallback(async (refresh = false) => {
    setScanning(true);
    const result = await api.get<{ providers: Provider[]; checked_at?: string }>(`/api/superadmin/providers${refresh ? "?refresh=1" : ""}`);
    setScanning(false);
    if (result.ok) {
      setProviders(result.data.providers);
      setCheckedAt(result.data.checked_at);
    } else report("bad", result.error);
  }, [report]);

  useEffect(() => {
    if (!allowed) {
      setLoading(false);
      return;
    }
    void (async () => {
      const ok = await loadOverview();
      setLoading(false);
      if (ok) void loadProviders();
    })();
  }, [allowed, loadOverview, loadProviders]);

  const probe = async (names: string[]) => {
    setProbing(names);
    const result = await api.post<{ results: Probe[] }>("/api/superadmin/providers/probe", { providers: names });
    setProbing([]);
    if (!result.ok) return report("bad", result.error);
    setProbes((prev) => ({ ...prev, ...Object.fromEntries(result.data.results.map((r) => [r.name, r])) }));
    const down = result.data.results.filter((r) => r.status !== "ok" && r.status !== "absent");
    report(
      down.length ? "bad" : "good",
      down.length
        ? `Sonde terminée : ${down.length} fournisseur(s) indisponible(s) (${down.map((r) => `${r.name} : ${STATUS[r.status]?.label ?? r.status}`).join(", ")}).`
        : "Sonde terminée : tous les fournisseurs sondés répondent.",
    );
  };

  const clearCooldowns = async () => {
    const result = await api.post<{ cleared: { live: number; voice: number } }>("/api/superadmin/cooldowns/clear", {});
    if (!result.ok) return report("bad", result.error);
    report("good", `Pauses levées : ${result.data.cleared.live} fournisseur(s) Live, ${result.data.cleared.voice} moteur(s) de voix.`);
    void loadOverview();
  };

  const save = async (changes: Record<string, string | null>) => {
    setSaving(true);
    const result = await api.put<{ applied: string[]; settings: Setting[]; history: HistoryEntry[] }>("/api/superadmin/settings", { changes });
    setSaving(false);
    if (!result.ok) return report("bad", `Réglage refusé : ${result.error}`);
    setDraft({});
    report("good", result.data.applied.length ? `${result.data.applied.length} réglage(s) appliqué(s), effectif(s) au prochain tour.` : "Aucun changement.");
    if (result.data.applied.length) notify("Réglages appliqués.");
    void loadOverview();
  };

  const modelsByProvider = useMemo(() => {
    const out: Record<string, string[]> = {};
    for (const p of providers ?? []) out[p.name] = (p.families ?? []).flatMap((f) => f.models);
    return out;
  }, [providers]);

  if (!allowed) {
    return (
      <EmptyState
        title="Accès réservé au super administrateur"
        detail="Déconnectez-vous puis saisissez le code confidentiel dans « Accès super administrateur » sur l’écran de connexion."
      />
    );
  }
  if (loading) return <LoadingState label="Chargement de l’espace super administrateur…" />;
  if (!overview) return <ErrorState message={error ?? "API d’administration indisponible."} onRetry={() => void loadOverview()} />;

  const pending = Object.keys(draft).length;
  const cooling = [...overview.cooldowns.live.map((n) => `Live ${n}`), ...overview.cooldowns.voice.map((n) => `voix ${n}`)];
  const configured = (providers ?? []).filter((p) => p.configured);
  const query = search.trim().toLowerCase();

  return (
    <div className="workflow sa">
      <div className="page-heading">
        <div>
          <p className="eyebrow">SUPER ADMINISTRATEUR · RÉGLAGES EN DIRECT DE L’API</p>
          <h2>Pilotage des fournisseurs d’IA</h2>
        </div>
        <div className="sa-heading-actions">
          <button type="button" className="secondary" onClick={() => void clearCooldowns()}>
            <Timer size={16} /> Lever les pauses
          </button>
          <button type="button" className="secondary" disabled={scanning} onClick={() => { void loadOverview(); void loadProviders(true); }}>
            <RefreshCw size={16} className={scanning ? "spin" : undefined} /> Actualiser
          </button>
        </div>
      </div>

      {/* ——— État effectif ——— */}
      <div className="sa-kpis">
        <section className="glass">
          <small>Mode vocal par défaut</small>
          <strong>{overview.effective.voice_mode === "turn" ? "Tour par tour" : "Live"}</strong>
        </section>
        <section className="glass">
          <small>Live, ordre d’essai</small>
          <strong className="sa-chain">{overview.effective.live_providers.join(" → ") || "aucun"}</strong>
        </section>
        <section className="glass">
          <small>Transcription</small>
          <strong className="sa-chain">{overview.effective.stt_order.join(" → ")}</strong>
        </section>
        <section className="glass">
          <small>Rotation texte</small>
          <strong className="sa-chain">{overview.effective.llm_providers.join(" → ") || "aucun"}</strong>
        </section>
      </div>
      {flash && (
        <p className={`sa-flash sa-flash-${flash.tone}`} role="status">
          <span>{flash.text}</span>
          <button type="button" onClick={() => setFlash(undefined)} aria-label="Masquer">
            ×
          </button>
        </p>
      )}
      {cooling.length > 0 && (
        <p className="sa-note sa-warning-note">
          En pause après un échec récent : {cooling.join(", ")}. « Lever les pauses » les remet en service immédiatement.
        </p>
      )}

      {/* ——— Consommation du jour ——— */}
      <UsagePanel usage={overview.usage} />

      {/* ——— Quotas et soldes ——— */}
      <section className="glass sa-section">
        <div className="section-title">
          <h3>
            <Gauge size={17} /> Quotas et soldes
          </h3>
          <button type="button" className="sa-link" disabled={probing.length > 0} onClick={() => void probe(configured.filter((p) => p.name !== "elevenlabs").map((p) => p.name))}>
            <Zap size={15} /> {probing.length > 1 ? "Sonde en cours…" : "Sonder tous les fournisseurs"}
          </button>
        </div>
        <p className="sa-note">
          L’inventaire ne consomme rien. La sonde envoie un appel d’un jeton par fournisseur et lit les quotas restants ; pour Gemini, elle
          consomme une requête du quota journalier de chaque clé. Seuls OpenRouter et ElevenLabs exposent un solde.
          {checkedAt && ` Inventaire du ${formatDateTime(checkedAt)}.`}
        </p>
        {!providers ? (
          <LoadingState label="Interrogation des fournisseurs…" />
        ) : (
          <div className="sa-providers">
            {providers.map((p) => {
              const result = probes[p.name];
              const status = result && result.status !== "absent" ? result.status : p.status;
              return (
                <article key={p.name} className={`sa-provider ${p.configured ? "" : "sa-off"}`}>
                  <header>
                    <div>
                      <b>{p.label}</b>
                      <small>{p.roles.map((r) => ROLE_LABELS[r] ?? r).join(" · ")}</small>
                    </div>
                    <StatusPill status={status} />
                  </header>
                  {p.configured && (
                    <dl>
                      {typeof p.model_count === "number" && (
                        <div>
                          <dt>Modèles visibles</dt>
                          <dd>{p.model_count}</dd>
                        </div>
                      )}
                      {p.balance && !p.balance.error && (
                        <div>
                          <dt>Solde</dt>
                          <dd className={p.balance.remaining <= 0 ? "sa-bad-text" : undefined}>
                            {formatAmount(p.balance)}
                            {p.balance.total > 0 && <small> sur {p.balance.total.toLocaleString("fr-FR")}</small>}
                          </dd>
                        </div>
                      )}
                      {p.balance && p.balance.total > 0 && (
                        <div className="sa-meter" aria-hidden>
                          <i style={{ width: `${Math.min(100, Math.max(0, (p.balance.used / p.balance.total) * 100))}%` }} />
                        </div>
                      )}
                      {p.subscription_status && (
                        <div>
                          <dt>Abonnement</dt>
                          <dd className={p.subscription_status === "past_due" ? "sa-bad-text" : undefined}>
                            {p.plan} · {p.subscription_status === "past_due" ? "paiement en retard" : p.subscription_status}
                          </dd>
                        </div>
                      )}
                      {p.keys?.map((k) => {
                        const probed = result?.keys?.find((r) => r.variable === k.variable);
                        return (
                          <div key={k.variable}>
                            <dt>{k.variable}</dt>
                            <dd>
                              <StatusPill status={probed?.status ?? k.status} />
                            </dd>
                          </div>
                        );
                      })}
                      {result?.limits &&
                        Object.entries(result.limits)
                          .filter(([h]) => !h.includes("reset") || h.includes("requests"))
                          .map(([h, v]) => (
                            <div key={h}>
                              <dt>{limitLabel(h)}</dt>
                              <dd>{/^\d+$/.test(v) ? Number(v).toLocaleString("fr-FR") : v}</dd>
                            </div>
                          ))}
                      {result && (
                        <div>
                          <dt>Sonde</dt>
                          <dd>
                            {result.model} · {result.latency_ms} ms
                          </dd>
                        </div>
                      )}
                    </dl>
                  )}
                  {(result?.error || p.error || p.balance?.error) && <p className="sa-error">{result?.error || p.error || p.balance?.error}</p>}
                  {result?.keys?.filter((k) => k.error).map((k) => (
                    <p className="sa-error" key={k.variable}>
                      {k.variable} : {k.error}
                    </p>
                  ))}
                  {p.configured && p.name !== "elevenlabs" && (
                    <button type="button" className="sa-link" disabled={probing.includes(p.name)} onClick={() => void probe([p.name])}>
                      <Activity size={14} /> {probing.includes(p.name) ? "Sonde…" : "Sonder"}
                    </button>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* ——— Familles de modèles ——— */}
      <section className="glass sa-section">
        <div className="section-title">
          <h3>
            <Boxes size={17} /> Familles de modèles par fournisseur
          </h3>
          <label className="sa-search">
            <Search size={15} />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Filtrer (ex. whisper, realtime, 2.5)" />
          </label>
        </div>
        {!providers ? null : configured.filter((p) => p.families?.length).length === 0 ? (
          <EmptyState title="Aucun modèle inventorié" />
        ) : (
          configured
            .filter((p) => p.families?.length)
            .map((p) => {
              const families = (p.families ?? [])
                .map((f) => ({ ...f, models: query ? f.models.filter((m) => m.toLowerCase().includes(query) || f.family.includes(query)) : f.models }))
                .filter((f) => f.models.length);
              if (query && families.length === 0) return null;
              const open = openProvider === p.name || Boolean(query);
              return (
                <div key={p.name} className="sa-family-block">
                  <button type="button" className="sa-family-head" aria-expanded={open} onClick={() => setOpenProvider(open && !query ? undefined : p.name)}>
                    <b>{p.label}</b>
                    <small>
                      {families.length} familles · {families.reduce((n, f) => n + f.models.length, 0)} modèles
                    </small>
                  </button>
                  {open && (
                    <div className="sa-families">
                      {families.map((f) => (
                        <details key={f.family}>
                          <summary>
                            <span>{f.family}</span>
                            <em>{f.models.length}</em>
                            {f.capabilities.map((c) => (
                              <i key={c}>{c}</i>
                            ))}
                          </summary>
                          <ul>
                            {f.models.map((m) => (
                              <li key={m}>{m}</li>
                            ))}
                          </ul>
                        </details>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
        )}
      </section>

      {/* ——— Réglages ——— */}
      {GROUPS.map((group) => (
        <section className="glass sa-section" key={group.id}>
          <div className="section-title">
            <h3>
              <SlidersHorizontal size={17} /> {group.title}
            </h3>
            <span>{group.detail}</span>
          </div>
          {overview.settings
            .filter((s) => s.group === group.id)
            .map((s) => (
              <SettingRow
                key={s.key}
                setting={s}
                value={draft[s.key] ?? s.value}
                dirty={s.key in draft}
                suggestions={s.provider ? modelsByProvider[s.provider] ?? [] : []}
                onChange={(v) =>
                  setDraft((prev) => {
                    const next = { ...prev };
                    if (v === s.value) delete next[s.key];
                    else next[s.key] = v;
                    return next;
                  })
                }
                onReset={() => void save({ [s.key]: null })}
              />
            ))}
        </section>
      ))}

      {/* ——— Historique ——— */}
      <section className="glass sa-section">
        <div className="section-title">
          <h3>
            <History size={17} /> Historique des réglages
          </h3>
          <span>{overview.history.length} modification(s)</span>
        </div>
        {overview.history.length === 0 ? (
          <EmptyState title="Aucune modification depuis le démarrage de l’API" />
        ) : (
          overview.history.slice(0, 15).map((h, i) => (
            <div className="row" key={`${h.at}-${h.key}-${i}`}>
              <div>
                <b>{overview.settings.find((s) => s.key === h.key)?.label ?? h.key}</b>
                <small>
                  {h.reset ? "Rétabli" : "Modifié"} {formatRelative(h.at)} · {h.from || "vide"} → {h.to || "vide"}
                </small>
              </div>
            </div>
          ))
        )}
      </section>

      <p className="sa-note">
        Les réglages s’appliquent au tour suivant, sans redéploiement. Ils sont conservés tant que le conteneur de l’API n’est pas
        reconstruit ; pour les rendre définitifs, reportez-les dans les variables du service. Les clés d’API ne sont jamais modifiables ici.
      </p>

      {pending > 0 && (
        <div className="sa-savebar glass" role="status">
          <span>{pending} réglage(s) en attente</span>
          <button type="button" className="secondary" onClick={() => setDraft({})}>
            Annuler
          </button>
          <button type="button" className="primary" disabled={saving} onClick={() => void save(draft)}>
            <Save size={16} /> {saving ? "Application…" : "Appliquer"}
          </button>
        </div>
      )}
    </div>
  );
}

function SettingRow({
  setting,
  value,
  dirty,
  suggestions,
  onChange,
  onReset,
}: {
  setting: Setting;
  value: string;
  dirty: boolean;
  suggestions: string[];
  onChange: (value: string) => void;
  onReset: () => void;
}) {
  const listId = `sa-models-${setting.key}`;
  return (
    <div className={`sa-setting ${dirty ? "sa-dirty" : ""}`}>
      <div className="sa-setting-text">
        <b>
          {setting.label}
          {setting.overridden && <span className="sa-pill sa-warning">surchargé</span>}
        </b>
        {setting.help && <small>{setting.help}</small>}
        <small className="sa-baseline">
          Valeur du service : <code>{setting.baseline || "vide"}</code>
        </small>
      </div>
      <div className="sa-setting-control">
        {setting.kind === "choice" && setting.options.length <= 3 && (
          <div className="sa-segment" role="radiogroup" aria-label={setting.label}>
            {setting.options.map((o) => (
              <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={value === o.value ? "active" : ""} onClick={() => onChange(o.value)}>
                {o.label}
              </button>
            ))}
          </div>
        )}
        {setting.kind === "choice" && setting.options.length > 3 && (
          <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={setting.label}>
            {setting.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        )}
        {setting.kind === "bool" && (
          <button type="button" className={`switch sa-switch ${value === "1" ? "on" : ""}`} aria-pressed={value === "1"} aria-label={setting.label} onClick={() => onChange(value === "1" ? "0" : "1")}>
            <i />
          </button>
        )}
        {setting.kind === "number" && (
          <input type="number" min={setting.min ?? undefined} max={setting.max ?? undefined} value={value} onChange={(e) => onChange(e.target.value)} aria-label={setting.label} />
        )}
        {setting.kind === "model" && (
          <>
            <input list={listId} value={value} spellCheck={false} onChange={(e) => onChange(e.target.value.trim())} placeholder="modèle par défaut du fournisseur" aria-label={setting.label} />
            <datalist id={listId}>
              {suggestions.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </>
        )}
        {setting.kind === "order" && <OrderControl setting={setting} value={value} onChange={onChange} />}
        {setting.overridden && (
          <button type="button" className="sa-link" onClick={onReset} title="Revenir à la valeur du service">
            <RotateCcw size={14} /> Rétablir
          </button>
        )}
      </div>
    </div>
  );
}

/** Liste ordonnée : cocher pour inclure, flèches pour l'ordre d'essai. */
function OrderControl({ setting, value, onChange }: { setting: Setting; value: string; onChange: (value: string) => void }) {
  const active = value.split(",").map((v) => v.trim()).filter(Boolean);
  const rest = setting.options.map((o) => o.value).filter((v) => !active.includes(v));
  const label = (v: string) => setting.options.find((o) => o.value === v)?.label ?? v;
  const move = (index: number, delta: number) => {
    const next = [...active];
    const [item] = next.splice(index, 1);
    next.splice(index + delta, 0, item);
    onChange(next.join(","));
  };
  return (
    <ol className="sa-order">
      {active.map((v, i) => (
        <li key={v}>
          <label>
            <input type="checkbox" checked disabled={active.length === 1} onChange={() => onChange(active.filter((a) => a !== v).join(","))} />
            <em>{i + 1}</em> {label(v)}
          </label>
          <span>
            <button type="button" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Monter ${label(v)}`}>
              <ArrowUp size={14} />
            </button>
            <button type="button" disabled={i === active.length - 1} onClick={() => move(i, 1)} aria-label={`Descendre ${label(v)}`}>
              <ArrowDown size={14} />
            </button>
          </span>
        </li>
      ))}
      {rest.map((v) => (
        <li key={v} className="sa-order-off">
          <label>
            <input type="checkbox" checked={false} onChange={() => onChange([...active, v].join(","))} /> {label(v)}
          </label>
        </li>
      ))}
    </ol>
  );
}
