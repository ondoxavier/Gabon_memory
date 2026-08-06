"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, RefreshCw } from "lucide-react";

export default function ScreenError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("écran en erreur", error);
  }, [error]);

  return (
    <div className="auth-boot">
      <div className="auth-boot-card glass" role="alert">
        <AlertTriangle aria-hidden />
        <h2>Cet écran n’a pas pu s’afficher</h2>
        <p>Le service est momentanément indisponible. Vous pouvez réessayer ou continuer avec l’assistant.</p>
        {error.digest && <p className="muted">Référence technique : {error.digest}</p>}
        <div className="form-actions">
          <button type="button" className="secondary" onClick={reset}>
            <RefreshCw size={16} /> Réessayer
          </button>
          <Link className="primary" href="/assistant">
            Ouvrir l’assistant
          </Link>
        </div>
      </div>
    </div>
  );
}
