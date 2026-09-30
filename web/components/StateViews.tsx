"use client";

import { AlertTriangle, Inbox, Loader2, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";

export function LoadingState({ label = "Chargement…" }: { label?: string }) {
  return (
    <div className="state-view" role="status">
      <Loader2 className="spin" aria-hidden />
      <p>{label}</p>
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="state-view error" role="alert">
      <AlertTriangle aria-hidden />
      <p>{message}</p>
      {onRetry && (
        <button type="button" className="secondary" onClick={onRetry}>
          <RefreshCw size={16} /> Réessayer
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
