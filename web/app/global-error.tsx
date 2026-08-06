"use client";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="fr">
      <body style={{ margin: 0, display: "grid", placeItems: "center", minHeight: "100vh", fontFamily: "Inter, sans-serif", background: "#0b0f10", color: "#f4f6f5" }}>
        <div style={{ maxWidth: 460, padding: 32, textAlign: "center" }} role="alert">
          <h1 style={{ fontSize: 22 }}>Moov Assist est momentanément indisponible</h1>
          <p style={{ color: "#98a4a0", lineHeight: 1.6 }}>
            Une erreur inattendue a interrompu l’application. Réessayez dans un instant.
            {error.digest ? ` Référence : ${error.digest}.` : ""}
          </p>
          <button
            type="button"
            onClick={reset}
            style={{ marginTop: 18, padding: "13px 20px", borderRadius: 14, border: 0, background: "#ff6a00", color: "#fff", fontWeight: 700, cursor: "pointer" }}
          >
            Réessayer
          </button>
        </div>
      </body>
    </html>
  );
}
