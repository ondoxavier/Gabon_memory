"use client";

import { FlaskConical } from "lucide-react";

/**
 * Signale explicitement qu'un écran affiche des données simulées, tant que les
 * API internes de Moov Gabon Telecom ne sont pas branchées.
 */
export default function SandboxBadge({ detail }: { detail?: string }) {
  return (
    <div className="sandbox-badge" role="status">
      <FlaskConical size={15} aria-hidden />
      <span>
        <b>Mode démonstration</b>
        {detail ? ` — ${detail}` : " — données simulées, aucune opération réelle."}
      </span>
    </div>
  );
}
