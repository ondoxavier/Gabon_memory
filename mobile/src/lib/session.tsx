import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, clearTokens, currentRefreshToken, loadTokens, saveTokens, setSessionLostHandler } from "./api";

export type Role = "CUSTOMER" | "AGENT" | "ADMIN";

export type SessionUser = {
  id: string;
  displayName: string;
  phone: string;
  initials: string;
  role: Role;
};

type MeResponse = { authenticated: boolean; role?: Role; user?: Partial<SessionUser> };

type OtpVerified = {
  verified: boolean;
  accessToken?: string;
  refreshToken?: string;
  role?: Role;
  user?: Partial<SessionUser>;
};

type SessionValue = {
  status: "loading" | "signedOut" | "signedIn";
  user: SessionUser | null;
  /** Étape 1 : mot de passe d'accès et numéro ; le code n'est jamais renvoyé ni affiché. */
  requestCode: (phone: string, password: string) => Promise<string | null>;
  /** Étape 2 : code de vérification ; renvoie un message d'erreur ou null. */
  verifyCode: (phone: string, password: string, code: string) => Promise<string | null>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
};

const SessionContext = createContext<SessionValue | null>(null);

function asUser(raw: Partial<SessionUser> | undefined, role: Role | undefined): SessionUser | null {
  if (!raw?.id) return null;
  return {
    id: raw.id,
    displayName: raw.displayName || raw.phone || "Client Moov Money",
    phone: raw.phone || "",
    initials: raw.initials || "MA",
    role: raw.role || role || "CUSTOMER",
  };
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<SessionValue["status"]>("loading");
  const [user, setUser] = useState<SessionUser | null>(null);

  const signOutLocally = useCallback(async () => {
    await clearTokens();
    setUser(null);
    setStatus("signedOut");
  }, []);

  const refreshUser = useCallback(async () => {
    const me = await api.get<MeResponse>("/api/auth/me");
    const next = me.ok && me.data.authenticated ? asUser(me.data.user, me.data.role) : null;
    if (next) {
      setUser(next);
      setStatus("signedIn");
    } else if (!me.ok && me.status !== 401 && me.retryable) {
      // Réseau absent au démarrage : la session reste, l'écran signalera l'erreur.
      setStatus("signedIn");
    } else {
      await signOutLocally();
    }
  }, [signOutLocally]);

  useEffect(() => {
    setSessionLostHandler(() => void signOutLocally());
    void (async () => {
      if (await loadTokens()) await refreshUser();
      else setStatus("signedOut");
    })();
    return () => setSessionLostHandler(null);
  }, [refreshUser, signOutLocally]);

  const requestCode = useCallback(async (phone: string, password: string) => {
    const res = await api.post<{ challengeId?: string }>("/api/auth/otp", { phone, password });
    return res.ok ? null : res.error;
  }, []);

  const verifyCode = useCallback(
    async (phone: string, password: string, code: string) => {
      const res = await api.post<OtpVerified>("/api/auth/otp", { phone, password, code });
      if (!res.ok) return res.error;
      if (!res.data.verified || !res.data.accessToken) return "Code incorrect.";
      await saveTokens(res.data.accessToken, res.data.refreshToken);
      const direct = asUser(res.data.user, res.data.role);
      if (direct) {
        setUser(direct);
        setStatus("signedIn");
      } else {
        await refreshUser();
      }
      return null;
    },
    [refreshUser],
  );

  const logout = useCallback(async () => {
    await api.post("/api/auth/logout", { refreshToken: currentRefreshToken() || undefined }).catch(() => undefined);
    await signOutLocally();
  }, [signOutLocally]);

  const value = useMemo(
    () => ({ status, user, requestCode, verifyCode, logout, refreshUser }),
    [status, user, requestCode, verifyCode, logout, refreshUser],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession doit être appelé sous SessionProvider");
  return value;
}
