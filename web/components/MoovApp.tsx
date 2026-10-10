"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Suspense, useCallback, useEffect, useState, type ReactNode } from "react";
import {
  AudioLines, Bell, Bot, Gauge, Gift, Headphones, Home, IdCard, LayoutDashboard, LockKeyhole, LogOut,
  Menu, Moon, ShieldCheck, Sun, UserRound, WalletCards, X,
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
import SuperAdminModule from "./modules/SuperAdminModule";
import AhyemeAvatar from "./AhyemeAvatar";
import { api } from "../lib/api-client";
import { screenAccess } from "../lib/screens";

const PUBLIC_SCREENS = new Set(["auth"]);

const navigation = [
  ["assistant", "Ayem", Bot],
  ["dashboard", "Accueil", Home],
  ["payments", "Paiements", WalletCards],
  ["support", "Assistance", Headphones],
  ["kyc", "Identité", IdCard],
  ["security", "Sécurité", LockKeyhole],
  ["notifications", "Notifications", Bell],
  ["offers", "Offres", Gift],
  ["profile", "Profil", UserRound],
  ["admin", "Administration", LayoutDashboard],
] as const;

/** Entrée visible seulement avec l'accès super administrateur (code confidentiel saisi à la connexion). */
const SUPER_ADMIN_NAV = ["superadmin", "Super administrateur", Gauge] as const;

type SessionUser = {
  id: string;
  displayName: string;
  phone: string;
  initials: string;
  locale?: string;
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
    const result = await api.get<{ authenticated: boolean; superAdmin?: boolean; user?: { id: string; displayName?: string; phone?: string; initials?: string; locale?: string } }>(
      "/api/auth/me",
    );
    if (!result.ok || !result.data.authenticated || !result.data.user) {
      setUser(null);
      return false;
    }
    const account = result.data.user;
    setUser({
      id: account.id,
      displayName: account.displayName || "Usager Moov",
      phone: account.phone || "",
      initials: account.initials || "MA",
      locale: account.locale,
      superAdmin: Boolean(result.data.superAdmin),
    });
    return true;
  }, []);

  useEffect(() => {
    const stored = localStorage.getItem("moov-theme");
    const next = stored === "dark" ? "dark" : "light";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const ok = await refreshSession();
      if (cancelled) return;
      setAuthReady(true);
      if (!ok && !PUBLIC_SCREENS.has(initialScreen)) {
        router.replace(`/auth?next=/${initialScreen}`);
        return;
      }
      if (ok && initialScreen === "auth") router.replace("/assistant");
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
    localStorage.setItem("moov-theme", next);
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
                  <AudioLines size={17} /> Conversation vocale en français, en fang et en yipunu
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
        <button className="close" onClick={() => setMenu(false)} type="button">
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
        <nav>
          {[...navigation, ...(user.superAdmin ? [SUPER_ADMIN_NAV] : [])].map(([path, label, Icon]) => (
            <Link
              key={path}
              href={`/${path}`}
              className={`${initialScreen === path ? "active" : ""} ${path === "assistant" ? "nav-assist" : ""}`}
              onClick={() => setMenu(false)}
            >
              <Icon size={20} />
              <span>{label}</span>
              {path === "notifications" && unread > 0 && <em className="nav-badge">{unread}</em>}
            </Link>
          ))}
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
        <div className="trust">
          <ShieldCheck />
          <div>
            <b>POC Kimba Connect</b>
            <small>CDC-MM-BOT-2026-03</small>
          </div>
        </div>
      </aside>
      <main>
        {showShell && !assistFocus && (
          <header>
            <button className="menu" onClick={() => setMenu(true)} type="button">
              <Menu />
            </button>
            <div>
              <span className="eyebrow">MOOV ASSIST · MOOV MONEY</span>
              <h1>{[...navigation, SUPER_ADMIN_NAV].find(([path]) => path === initialScreen)?.[1]}</h1>
            </div>
            <div className="header-actions">
              <button
                type="button"
                className="theme-toggle"
                onClick={toggleTheme}
                aria-label={theme === "light" ? "Passer en mode sombre" : "Passer en mode clair"}
              >
                {theme === "light" ? <Moon size={16} /> : <Sun size={16} />}
                <span className="theme-label">{theme === "light" ? " Sombre" : " Clair"}</span>
              </button>
              <button className="avatar" type="button" title={user.displayName}>
                {user.initials}
              </button>
            </div>
          </header>
        )}
        {showShell && assistFocus && (
          <header className="assist-topbar assist-topbar--desk">
            <button className="menu" onClick={() => setMenu(true)} type="button">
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
          {wrapScreen(initialScreen, renderScreen(initialScreen, notify, user, setUnread, setPersona))}
        </div>
      </main>
      {showShell && (
        <nav ref={setFooter} className="mobile-footer" aria-label="Navigation mobile">
          <Link href="/dashboard" className={initialScreen === "dashboard" ? "active" : ""}>
            <Home size={20} />
            <span>Accueil</span>
          </Link>
          <Link href="/assistant" className={initialScreen === "assistant" ? "active" : ""}>
            <Bot size={20} />
            <span>Assistant</span>
          </Link>
          <Link href="/support" className={initialScreen === "support" ? "active" : ""}>
            <Headphones size={20} />
            <span>Aide</span>
          </Link>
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
      return <AssistantStage notify={notify} onPersona={onPersona} />;
    case "payments":
      return <PaymentsModule notify={notify} />;
    case "support":
      return <SupportModule notify={notify} />;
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
      return <AdminModule notify={notify} />;
    case "superadmin":
      return <SuperAdminModule notify={notify} allowed={Boolean(user.superAdmin)} />;
    default:
      return <HomeModule displayName={user.displayName} onUnreadChange={setUnread} />;
  }
}
