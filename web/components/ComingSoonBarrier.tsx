"use client";

type Props = {
  title?: string;
  /** Texte explicatif spécifique à l’écran. Par défaut, message générique CDC. */
  detail?: React.ReactNode;
  /** Mention courte sous le détail (ex. « Intégration partenaire requise »). */
  status?: string;
  children?: React.ReactNode;
  /** Si true, affiche le contenu flou derrière la barrière */
  showPreview?: boolean;
};

/** Barrière translucide pour écrans non branchés au backend FastAPI. */
export default function ComingSoonBarrier({
  title = "Bientôt disponible",
  detail,
  status = "Aperçu · accès bientôt",
  children,
  showPreview = true,
}: Props) {
  return (
    <div className="soon-wrap">
      {showPreview && children ? (
        <div className="soon-preview" aria-hidden>
          {children}
        </div>
      ) : null}
      <div className="soon-barrier" role="dialog" aria-modal="true" aria-labelledby="soon-title">
        <div className="soon-card glass">
          <p className="eyebrow">MOOV MONEY · GABON</p>
          <h2 id="soon-title">{title}</h2>
          <p>
            {detail ?? (
              <>
                Aperçu du périmètre CDC (Kimba Connect) — visible pour la démo, non
                encore branché. Quand le POC sera retenu, ces écrans s’activeront.
                En attendant, utilisez <a href="/assistant"><strong>Moov Assist</strong></a> —
                l’expérience vocale principale.
              </>
            )}
          </p>
          <p className="soon-status">{status}</p>
          <a className="primary" href="/assistant" style={{ marginTop: 18 }}>
            Ouvrir l’assistant
          </a>
        </div>
      </div>
    </div>
  );
}
