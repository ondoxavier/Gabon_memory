"use client";

type Props = {
  title?: string;
  children?: React.ReactNode;
  showPreview?: boolean;
};

/** Aperçu produit : le contenu reste visible avec un statut de développement. */
export default function ComingSoonBarrier({ children }: Props) {
  return (
    <div className="screen-preview">
      <div className="development-banner" role="status">
        <span className="development-dot" aria-hidden />
        <strong>En cours de développement</strong>
        <span>Vision produit Moov Assist — fonctionnalités connectées progressivement.</span>
      </div>
      {children}
    </div>
  );
}
