"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { noticeDuration, toUserNotice } from "../lib/user-notice";

type ToastState = { id: number; text: string; ms: number; leaving: boolean } | null;

const EXIT_MS = 240;

/**
 * Notification unique de l'application. Le message est traduit pour le client
 * (le texte technique d'origine part en console), reste affiché le temps de le
 * lire, se met en pause au survol ou au focus, et se ferme d'un geste.
 * Un seul minuteur à la fois : une notification ne coupe plus la suivante.
 */
export function useToast() {
  const [toast, setToast] = useState<ToastState>(null);
  const timer = useRef<number | null>(null);
  const remaining = useRef(0);
  const startedAt = useRef(0);
  /** Pendant l'animation de sortie, ni pause ni reprise : la sortie va au bout. */
  const leaving = useRef(false);

  const clear = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };

  const dismiss = useCallback(() => {
    clear();
    leaving.current = true;
    setToast((t) => (t ? { ...t, leaving: true } : t));
    timer.current = window.setTimeout(() => setToast(null), EXIT_MS);
  }, []);

  const arm = useCallback(
    (ms: number) => {
      clear();
      remaining.current = ms;
      startedAt.current = Date.now();
      timer.current = window.setTimeout(dismiss, ms);
    },
    [dismiss],
  );

  const notify = useCallback(
    (raw: string) => {
      const text = toUserNotice(raw);
      if (text !== raw) console.info("[notification] message d’origine :", raw);
      const ms = noticeDuration(text);
      leaving.current = false;
      setToast({ id: Date.now(), text, ms, leaving: false });
      arm(ms);
    },
    [arm],
  );

  const pause = useCallback(() => {
    if (timer.current === null || leaving.current) return;
    clear();
    remaining.current -= Date.now() - startedAt.current;
  }, []);

  const resume = useCallback(() => {
    if (timer.current !== null || leaving.current) return;
    arm(Math.max(1_500, remaining.current));
  }, [arm]);

  useEffect(() => clear, []);

  return { toast, notify, dismiss, pause, resume };
}

export function Toast({
  toast,
  onDismiss,
  onPause,
  onResume,
}: {
  toast: ToastState;
  onDismiss: () => void;
  onPause: () => void;
  onResume: () => void;
}) {
  if (!toast) return null;
  return (
    <div
      key={toast.id}
      className={`toast${toast.leaving ? " is-leaving" : ""}`}
      role="status"
      aria-live="polite"
      style={{ ["--toast-ms" as string]: `${toast.ms}ms` }}
      onMouseEnter={onPause}
      onMouseLeave={onResume}
      onFocus={onPause}
      onBlur={onResume}
    >
      <span className="toast-text">{toast.text}</span>
      <button type="button" className="toast-close" onClick={onDismiss} aria-label="Fermer la notification">
        <X size={15} aria-hidden />
      </button>
      <span className="toast-progress" aria-hidden />
    </div>
  );
}
