"use client";

import { useEffect, useState } from "react";
import { Smartphone } from "lucide-react";

type ApkInfo = { version: string; file: string; bytes: number };

/**
 * Téléchargement de l'application Android (APK construit par
 * `scripts/build_android_apk.sh`, déposé dans `public/download/`). Rien ne
 * s'affiche tant que la fiche `moov-assist.json` n'est pas publiée.
 */
export default function AndroidApkLink({ desktop = false }: { desktop?: boolean }) {
  const [info, setInfo] = useState<ApkInfo | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/download/moov-assist.json", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: ApkInfo | null) => {
        if (alive && data?.file) setInfo(data);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  if (!info) return null;
  const size = Math.max(1, Math.round(info.bytes / 1_048_576));

  return (
    // Seul sur ordinateur ; sur téléphone, il s'insère dans le bandeau d'installation existant.
    <div className={desktop ? "install-mobile-bar" : undefined} style={desktop ? undefined : { display: "grid", gap: 8 }}>
      <a className="install-mobile-link" href={info.file} download="moov-assist.apk" type="application/vnd.android.package-archive">
        <Smartphone size={16} />
        Télécharger l’application Android
      </a>
      <p className="install-mobile-hint">
        Version {info.version} · {size} Mo ·{" "}
        {desktop
          ? "fichier à ouvrir sur un téléphone Android."
          : "si Android le demande, autorisez votre navigateur à installer l’application."}
      </p>
    </div>
  );
}
