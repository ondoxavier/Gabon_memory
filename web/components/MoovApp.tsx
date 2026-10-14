"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Suspense, useCallback, useEffect, useState, type ReactNode } from "react";
import {
  AudioLines, Bell, Bot, Gauge, Gift, Headphones, Home, IdCard, Inbox, LayoutDashboard, LockKeyhole, LogOut,
  Menu, MessageCircleQuestion, Moon, ShieldCheck, Sun, UserRound, WalletCards, X,
} from "lucide-react";
import { AuthWorkflow } from "./Workflows";
import ComingSoonBarrier from "./ComingSoonBarrier";
import AssistantStage from "./AssistantStage";
import PwaRegister from "./PwaRegister";
import MoovLogo from "./MoovLogo";
import PersonaAvatar from "./PersonaAvatar";
import { Toast, useToast } from "./Toast";
import { personaName, type Persona } from "../lib/personas";
import InstallPrompt from "./InstallPrompt";
import HomeModule from "./modules/HomeModule";
import PaymentsModule from "./modules/PaymentsModule";
import SupportModule from "./modules/SupportModule";
import IdentityModule from "./modules/IdentityModule";
import SecurityModule from "./modules/SecurityModule";
import NotificationsModule from "./modules/NotificationsModule";
import OffersModule from "./modules/OffersModule";
import ProfileModule from "./modules/ProfileModule";
import AdminModule from "./modules/AdminModule";
import AgentModule from "./modules/AgentModule";
import SuperAdminModule from "./modules/SuperAdminModule";
import AhyemeAvatar from "./AhyemeAvatar";
import { api } from "../lib/api-client";
import { homeScreenFor, screenAccess, screenAllowed, type ScreenRole } from "../lib/screens";
import { EmptyState, LoadingState } from "./StateViews";
import roleStyles from "./modules/RoleSpaces.module.css";

const PUBLIC_SCREENS = new Set(["auth"]);

type NavEntry = readonly [string, string, typeof Bot];

/** Écrans du compte Moov Money : l'expérience client complète. */
const CUSTOMER_NAV: readonly NavEntry[] = [
  ["assistant", "Ayem", Bot],
  ["dashboard", "Accueil", Home],
  ["payments", "Paiements", WalletCards],
  ["support", "Assistance", Headphones],
  ["kyc", "Identité", IdCard],
  ["security", "Sécurité", LockKeyhole],
  ["notifications", "Notifications", Bell],
  ["offers", "Offres", Gift],
  ["profile", "Profil", UserRound],
];

const AGENT_SCREEN: NavEntry = ["conseiller", "Espace conseiller", Inbox];
const ADMIN_SCREEN: NavEntry = ["admin", "Administration", LayoutDashboard];
/** Entrée visible seulement avec l'accès super administrateur (rôle ADMIN et code confidentiel saisi à la connexion). */
const SUPER_ADMIN_NAV: NavEntry = ["superadmin", "Super administrateur", Gauge];

/** Écrans du conseiller : son espace de travail, l'assistante et son propre compte. */
const AGENT_NAV: readonly NavEntry[] = [
  AGENT_SCREEN,
  ["assistant", "Ayem", Bot],
  ["notifications", "Notifications", Bell],
  ["security", "Sécurité", LockKeyhole],
  ["profile", "Profil", UserRound],
];

type NavSection = { label?: string; entries: readonly NavEntry[] };

/**
 * Navigation par rôle. Elle ne protège rien : chaque route d'API applique son
 * propre contrôle de rôle. Elle évite seulement de montrer des écrans
 * inutilisables. Le compte administrateur de démonstration garde son espace
 * client, puisqu'il porte aussi un portefeuille.
 */
function navigationFor(user: SessionUser): NavSection[] {
  if (user.role === "AGENT") return [{ entries: AGENT_NAV }];
  if (user.role === "ADMIN") {
    return [
      { label: "Pilotage", entries: [ADMIN_SCREEN, AGENT_SCREEN, ...(user.superAdmin ? [SUPER_ADMIN_NAV] : [])] },
      { label: "Mon compte", entries: CUSTOMER_NAV },
    ];
  }
  return [{ entries: CUSTOMER_NAV }];
}

const ALL_SCREENS: readonly NavEntry[] = [...CUSTOMER_NAV, AGENT_SCREEN, ADMIN_SCREEN, SUPER_ADMIN_NAV];

const SPACE_LABELS: Partial<Record<ScreenRole, string>> = { AGENT: "Espace conseiller", ADMIN: "Espace administrateur" };

type SessionUser = {
  id: string;
  displayName: string;
  phone: string;
  initials: string;
  locale?: string;
  role: ScreenRole;
  superAdmin?: boolean;
};

export default function MoovApp({ initialScreen }: { initialScreen: string }) {
  const router = useRouter();
  const [menu, setMenu] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [user, setUser] = useState<SessionUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [unread, setUnread] = useState(0);
  const [footer, setFooter] = useState<HTMLElement | null>(null);
  /** Personnage annoncé par la scène assistant : son visage et son nom prennent la barre d'en-tête. */
  const [persona, setPersona] = useState<Persona | null>(null);

  const { toast, notify, dismiss: dismissToast, pause: pauseToast, resume: resumeToast } = useToast();
  const toastNode = <Toast toast={toast} onDismiss={dismissToast} onPause={pauseToast} onResume={resumeToast} />;

  const refreshSession = useCallback(async () => {
    const result = await api.get<{
      authenticated: boolean;
      superAdmin?: boolean;
      role?: ScreenRole;
      user?: { id: string; displayName?: string; phone?: string; initials?: string; locale?: string; role?: ScreenRole };
    }>("/api/auth/me");
    if (!result.ok || !result.data.authenticated || !result.data.user) {
      setUser(null);
      return null;
    }
    const account = result.data.user;
    const role = result.data.role ?? account.role ?? "CUSTOMER";
    setUser({
      id: account.id,
      displayName: account.displayName || "Usager Moov",
      phone: account.phone || "",
      initials: account.initials || "MA",
      locale: account.locale,
      role,
      superAdmin: role === "ADMIN" && Boolean(result.data.superAdmin),
    });
    return role;
  }, []);

  useEffect(() => {
    // Stockage indisponible (navigation privée, données bloquées) : thème clair par défaut.
    let stored: string | null = null;
    try {
      stored = localStorage.getItem("moov-theme");
    } catch {
      stored = null;
    }
    const next = stored === "dark" ? "dark" : "light";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const role = await refreshSession();
      if (cancelled) return;
      setAuthReady(true);
      if (!role && !PUBLIC_SCREENS.has(initialScreen)) {
        router.replace(`/auth?next=/${initialScreen}`);
        return;
      }
      if (role && initialScreen === "auth") router.replace(`/${homeScreenFor(role)}`);
    })();
    return () => {
      cancelled = true;
    };
  }, [initialScreen, refreshSession, router]);

  useEffect(() => {
    if (!user || PUBLIC_SCREENS.has(initialScreen)) return;
    void api.get<{ unread: number }>("/api/notifications").then((result) => {
      if (result.ok) setUnread(result.data.unread ?? 0);
    });
  }, [user, initialScreen]);

  const toggleTheme = () => {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem("moov-theme", next);
    } catch {
      // Préférence non mémorisée : le thème choisi reste appliqué pour cette visite.
    }
  };

  const logout = async () => {
    setLoggingOut(true);
    try {
      await api.post("/api/auth/logout");
    } finally {
      setUser(null);
      setLoggingOut(false);
      notify("Déconnecté");
      router.replace("/");
    }
  };

  const assistFocus = initialScreen === "assistant";
  const showShell = initialScreen !== "auth";
  const spaceLabel = user ? SPACE_LABELS[user.role] : undefined;

  /**
   * Hauteur réelle de la barre de navigation basse, que chaque écran réserve
   * en padding puisqu'elle est en `position:fixed`.
   *
   * La mesure suit le nœud (ref de rappel) et non le rendu : l'écran de
   * chargement s'affiche avant la barre, si bien qu'un effet dépendant du
   * rendu mesurait un nœud absent et ne se rejouait jamais — la variable
   * restait vide et toute la mise en page retombait sur une valeur devinée.
   */
  useEffect(() => {
    if (!footer) {
      document.documentElement.style.removeProperty("--assist-nav-h");
      return;
    }
    const sync = () => {
      const height = Math.ceil(footer.getBoundingClientRect().height);
      if (height > 0) document.documentElement.style.setProperty("--assist-nav-h", `${height}px`);
    };
    sync();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(sync) : null;
    observer?.observe(footer);
    window.addEventListener("resize", sync);
    window.addEventListener("orientationchange", sync);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", sync);
      window.removeEventListener("orientationchange", sync);
    };
  }, [footer]);

  if (!authReady) {
    return (
      <div className="auth-boot">
        <PwaRegister />
        <div className="auth-boot-card glass">
          <MoovLogo height={56} plate />
          <p>Chargement Moov Assist…</p>
        </div>
      </div>
    );
  }

  if (!user && initialScreen === "auth") {
    return (
      <div className="app-shell shell-auth">
        <PwaRegister />
        <main className="auth-main">
          <header className="auth-header">
            <Link href="/" className="brand-link" aria-label="Accueil Moov Assist">
              <MoovLogo height={44} plate />
            </Link>
            <button
              type="button"
              className="theme-toggle"
              onClick={toggleTheme}
              aria-label={theme === "light" ? "Passer en mode sombre" : "Passer en mode clair"}
            >
              {theme === "light" ? <Moon size={16} /> : <Sun size={16} />}
            </button>
          </header>
          <div className="content auth-content">
            <aside className="auth-aside" aria-hidden>
              <span className="auth-aside-badge">
                <ShieldCheck size={14} /> Mode démonstration sécurisé
              </span>
              <h2>
                Votre espace <span>Moov Assist</span>
              </h2>
              <p>
                Ayem vous accompagne sur votre identité et votre portefeuille Moov Money, à la voix ou par écrit. Les opérations se confirment
                uniquement par *555#, jamais par un PIN saisi dans la conversation.
              </p>
              <ul>
                <li>
                  <LockKeyhole size={17} /> Accès protégé par mot de passe et code de vérification
                </li>
                <li>
                  <AudioLines size={17} /> Ayem vous répond en français, OBIANG en fang, MOUSSAVOU vous accueille en yipunu et IGONDJO vous accueille en myènè
                </li>
                <li>
                  <WalletCards size={17} /> Solde, historique et envois en environnement de démonstration
                </li>
              </ul>
              <div className="auth-aside-ayem">
                <AhyemeAvatar size={46} ring />
                <div>
                  <strong>Ayem</strong>
                  <small>Assistante virtuelle Moov Money</small>
                </div>
              </div>
            </aside>
            <Suspense fallback={<div className="glass form-card"><p>Chargement…</p></div>}>
              <AuthWorkflow notify={notify} />
            </Suspense>
          </div>
        </main>
        {toastNode}
      </div>
    );
  }

  if (!user) {
    return (
      <div className="auth-boot">
        <PwaRegister />
        <div className="auth-boot-card glass">
          <p>Redirection vers la connexion…</p>
        </div>
      </div>
    );
  }

  return (
    <div className={`app-shell ${assistFocus ? "shell-assist" : ""}`}>
      <PwaRegister />
      {menu && <button type="button" className="sidebar-backdrop" aria-label="Fermer le menu" onClick={() => setMenu(false)} />}
      <aside className={`sidebar ${menu ? "open" : ""}`}>
        <button className="close" onClick={() => setMenu(false)} type="button" aria-label="Fermer le menu">
          <X />
        </button>
        <div className="brand">
          <Link href="/assistant" className="brand-link" onClick={() => setMenu(false)}>
            <MoovLogo height={48} plate={theme === "dark"} />
          </Link>
          <p className="brand-caption">Moov Money · Gabon</p>
          <p className="sidebar-user">
            {user.displayName}
            <small>+241 {user.phone}</small>
          </p>
        </div>
        <nav aria-label="Navigation principale">
          {navigationFor(user).flatMap((section, index) => [
            ...(section.label ? [<p key={`section-${index}`} className={roleStyles.navSection}>{section.label}</p>] : []),
            ...section.entries.map(([path, label, Icon]) => (
              <Link
                key={path}
                href={`/${path}`}
                className={`${initialScreen === path ? "active" : ""} ${path === "assistant" && user.role === "CUSTOMER" ? "nav-assist" : ""}`}
                aria-current={initialScreen === path ? "page" : undefined}
                onClick={() => setMenu(false)}
              >
                <Icon size={20} />
                <span>{label}</span>
                {path === "notifications" && unread > 0 && <em className="nav-badge">{unread}</em>}
              </Link>
            )),
          ])}
          {user.role === "CUSTOMER" && (
            <Link href="/support?conseiller=1" className={roleStyles.advisorButton} onClick={() => setMenu(false)}>
              <MessageCircleQuestion size={20} />
              <span>Parler à un conseiller</span>
            </Link>
          )}
        </nav>
        <div className="sidebar-install">
          <InstallPrompt compact />
        </div>
        <button
          type="button"
          className="theme-toggle sidebar-theme"
          onClick={toggleTheme}
          aria-label={theme === "light" ? "Passer en mode sombre" : "Passer en mode clair"}
        >
          {theme === "light" ? <Moon size={16} /> : <Sun size={16} />}
          <span>{theme === "light" ? "Mode sombre" : "Mode clair"}</span>
        </button>
        <button type="button" className="logout-btn" disabled={loggingOut} onClick={() => void logout()}>
          <LogOut size={18} />
          {loggingOut ? "Déconnexion…" : "Déconnexion"}
        </button>
      </aside>
      <main>
        {showShell && !assistFocus && (
          <header>
            <button className="menu" onClick={() => setMenu(true)} type="button" aria-label="Ouvrir le menu">
              <Menu />
            </button>
            <div>
              <span className="eyebrow">MOOV ASSIST · MOOV MONEY</span>
              <h1>{ALL_SCREENS.find(([path]) => path === initialScreen)?.[1]}</h1>
            </div>
            <div className="header-actions">
              {spaceLabel && <span className={roleStyles.roleBadge}>{spaceLabel}</span>}
              <button
                type="button"
                className="theme-toggle"
                onClick={toggleTheme}
                aria-label={theme === "light" ? "Passer en mode sombre" : "Passer en mode clair"}
              >
                {theme === "light" ? <Moon size={16} /> : <Sun size={16} />}
                <span className="theme-label">{theme === "light" ? " Sombre" : " Clair"}</span>
              </button>
              <span className="avatar" title={user.displayName} aria-hidden style={{ display: "grid", placeItems: "center" }}>
                {user.initials}
              </span>
            </div>
          </header>
        )}
        {showShell && assistFocus && (
          <header className="assist-topbar assist-topbar--desk">
            <button className="menu" onClick={() => setMenu(true)} type="button" aria-label="Ouvrir le menu">
              <Menu />
            </button>
            <div className="assist-topbar-id">
              <span className="persona-swap" key={persona?.id || "ayem"}>
                <PersonaAvatar persona={persona} size={40} ring />
              </span>
              <div>
                <span className="eyebrow">MOOV ASSIST · MOOV MONEY</span>
                <h1 className="ahyeme-title persona-name-swap" key={persona?.id || "ayem"}>{personaName(persona)}</h1>
              </div>
            </div>
            <div className="header-actions">
              {spaceLabel && <span className={roleStyles.roleBadge}>{spaceLabel}</span>}
              <button
                type="button"
                className="theme-toggle"
                onClick={toggleTheme}
                aria-label={theme === "light" ? "Passer en mode sombre" : "Passer en mode clair"}
              >
                {theme === "light" ? <Moon size={16} /> : <Sun size={16} />}
                <span className="theme-label">{theme === "light" ? " Sombre" : " Clair"}</span>
              </button>
            </div>
          </header>
        )}
        <div className={`content ${assistFocus ? "assist-focus" : ""}`}>
          {screenAllowed(initialScreen, user.role) ? (
            wrapScreen(initialScreen, renderScreen(initialScreen, notify, user, setUnread, setPersona))
          ) : (
            <EmptyState
              title="Espace réservé"
              detail={
                initialScreen === "conseiller"
                  ? "Cet espace est réservé aux conseillers et aux administrateurs."
                  : "Cet espace est réservé aux administrateurs."
              }
              action={
                <Link href={`/${homeScreenFor(user.role)}`} className="primary">
                  Revenir à mon espace
                </Link>
              }
            />
          )}
        </div>
      </main>
      {showShell && (
        <nav ref={setFooter} className="mobile-footer" aria-label="Navigation mobile">
          {user.role === "AGENT" ? (
            // L'accueil d'un conseiller est son espace de dossiers (`homeScreenFor`), sans écran client.
            <Link href={`/${homeScreenFor(user.role)}`} className={initialScreen === homeScreenFor(user.role) ? "active" : ""}>
              <Inbox size={20} />
              <span>Dossiers</span>
            </Link>
          ) : (
            <Link href="/dashboard" className={initialScreen === "dashboard" ? "active" : ""}>
              <Home size={20} />
              <span>Accueil</span>
            </Link>
          )}
          <Link href="/assistant" className={initialScreen === "assistant" ? "active" : ""}>
            <Bot size={20} />
            <span>Assistant</span>
          </Link>
          {user.role === "CUSTOMER" ? (
            <Link href="/support" className={initialScreen === "support" ? "active" : ""}>
              <Headphones size={20} />
              <span>Aide</span>
            </Link>
          ) : user.role === "AGENT" ? (
            <Link href="/notifications" className={initialScreen === "notifications" ? "active" : ""}>
              <Bell size={20} />
              <span>Alertes</span>
            </Link>
          ) : (
            <Link href="/conseiller" className={initialScreen === "conseiller" ? "active" : ""}>
              <Inbox size={20} />
              <span>Dossiers</span>
            </Link>
          )}
          <button type="button" onClick={() => setMenu(true)} aria-label="Ouvrir le menu">
            <Menu size={20} />
            <span>Menu</span>
          </button>
        </nav>
      )}
      {toastNode}
    </div>
  );
}

const COMING_SOON_COPY: Record<string, { title: string; detail: ReactNode; status: string }> = {};

function wrapScreen(screen: string, node: ReactNode) {
  if (screenAccess(screen) !== "coming_soon") return node;
  const copy = COMING_SOON_COPY[screen];
  return (
    <ComingSoonBarrier title={copy?.title ?? "Bientôt disponible"} detail={copy?.detail} status={copy?.status}>
      {node}
    </ComingSoonBarrier>
  );
}

function renderScreen(
  screen: string,
  notify: (message: string) => void,
  user: SessionUser,
  setUnread: (count: number) => void,
  onPersona: (persona: Persona | null) => void,
) {
  switch (screen) {
    case "auth":
      return <AuthWorkflow notify={notify} />;
    case "assistant":
      return <AssistantStage notify={notify} onPersona={onPersona} role={user.role} userName={user.displayName} />;
    case "conseiller":
      return <AgentModule notify={notify} role={user.role} userId={user.id} />;
    case "payments":
      return <PaymentsModule notify={notify} />;
    case "support":
      // `useSearchParams` (paramètre ?conseiller=1) exige une frontière Suspense.
      return (
        <Suspense fallback={<LoadingState label="Chargement de l’assistance…" />}>
          <SupportModule notify={notify} />
        </Suspense>
      );
    case "kyc":
      return <IdentityModule notify={notify} />;
    case "security":
      return <SecurityModule notify={notify} phone={user.phone} />;
    case "notifications":
      return <NotificationsModule notify={notify} onUnreadChange={setUnread} />;
    case "offers":
      return <OffersModule notify={notify} />;
    case "profile":
      return <ProfileModule notify={notify} initials={user.initials} />;
    case "admin":
      return <AdminModule notify={notify} superAdmin={Boolean(user.superAdmin)} />;
    case "superadmin":
      return <SuperAdminModule notify={notify} allowed={user.role === "ADMIN" && Boolean(user.superAdmin)} />;
    default:
      return <HomeModule displayName={user.displayName} onUnreadChange={setUnread} />;
  }
}
