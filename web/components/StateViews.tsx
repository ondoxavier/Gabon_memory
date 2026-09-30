"use client";

import { AlertTriangle, Inbox, Loader2, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";

export function LoadingState({ label = "Chargement…" }: { label?: string }) {
  return (
    <div className="state-view" role="status">
      <Loader2 className="spin" aria-hidden />
      <p>{label}</p>
    </div>
  );
}

/** Décompte dérivé d'un en-tête Retry-After, pour ne pas laisser relancer une requête trop tôt. */
function useCountdownMs(retryAfterMs?: number) {
  const [remaining, setRemaining] = useState(retryAfterMs ?? 0);
  useEffect(() => {
    setRemaining(retryAfterMs ?? 0);
    if (!retryAfterMs) return;
    const interval = setInterval(() => setRemaining((value) => Math.max(0, value - 1000)), 1000);
    return () => clearInterval(interval);
  }, [retryAfterMs]);
  return remaining;
}

export function ErrorState({
  message,
  onRetry,
  retryAfterMs,
}: {
  message: string;
  onRetry?: () => void;
  /** Délai minimal (ms) avant de pouvoir relancer, dérivé d'un en-tête Retry-After. */
  retryAfterMs?: number;
}) {
  const remaining = useCountdownMs(retryAfterMs);
  const waiting = remaining > 0;
  return (
    <div className="state-view error" role="alert">
      <AlertTriangle aria-hidden />
      <p>{message}</p>
      {onRetry && (
        <button type="button" className="secondary" onClick={onRetry} disabled={waiting}>
          <RefreshCw size={16} aria-hidden /> {waiting ? `Réessayer dans ${Math.ceil(remaining / 1000)} s` : "Réessayer"}
        </button>
      )}
    </div>
  );
}

export function EmptyState({ title, detail, action }: { title: string; detail?: string; action?: ReactNode }) {
  return (
    <div className="state-view">
      <Inbox aria-hidden />
      <p>
        <b>{title}</b>
      </p>
      {detail && <small>{detail}</small>}
      {action}
    </div>
  );
}
