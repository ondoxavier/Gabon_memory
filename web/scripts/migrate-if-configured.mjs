#!/usr/bin/env node
/**
 * Applique les migrations avant le build quand une base est configurée.
 *
 * Le socle fonctionne sans base (projection en mémoire du jeu de démonstration),
 * donc l'absence de `DATABASE_URL` ne doit pas faire échouer un déploiement de
 * preview ; en revanche, une base configurée mais non migrée casserait tous les
 * écrans, et là il faut échouer bruyamment.
 */
import { spawnSync } from "node:child_process";

if (!process.env.DATABASE_URL) {
  console.log("[build] DATABASE_URL absente — migrations ignorées, mode démonstration en mémoire.");
  process.exit(0);
}

console.log("[build] application des migrations Prisma…");
const result = spawnSync("npx", ["prisma", "migrate", "deploy"], { stdio: "inherit", shell: process.platform === "win32" });
process.exit(result.status ?? 1);
