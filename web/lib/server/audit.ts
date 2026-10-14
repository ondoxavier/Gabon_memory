import { createHash } from "node:crypto";
import { db, hasDatabase } from "./db";

export type AuditActor = { id: string; role: string };

export type AuditOptions = {
  resourceId?: string;
  /** Utilisateur concerné ou, à défaut d'acteur distinct, auteur de l'action. */
  userId?: string;
  /** Qui a agi (conseiller, administrateur, client) : obligatoire pour toute action de back-office. */
  actor?: AuditActor;
  metadata?: Record<string, unknown>;
};

export type AuditRecord = {
  id: string;
  action: string;
  resource: string;
  outcome: string;
  resourceId?: string;
  userId?: string;
  actorId?: string;
  actorRole?: string;
  createdAt: string;
  hash: string;
};

/**
 * Journal en mémoire quand aucune base n'est configurée, pour que l'espace
 * administrateur montre les consultations et décisions de la démonstration.
 * Borné : seuls les derniers événements du processus sont conservés.
 */
const MEMORY_LIMIT = 200;
const memoryJournal: AuditRecord[] = [];

/**
 * Journal chaîné par hachage. Les métadonnées ne doivent contenir aucune
 * donnée personnelle en clair (pas de numéro, pas de contenu de message) :
 * références, statuts et rôles suffisent à reconstituer qui a fait quoi.
 */
export async function audit(action: string, resource: string, outcome: string, options: AuditOptions = {}) {
  const metadata = options.actor
    ? { ...(options.metadata ?? {}), actorId: options.actor.id, actorRole: options.actor.role }
    : options.metadata;
  const userId = options.actor?.id ?? options.userId;

  if (!hasDatabase()) {
    const previousHash = memoryJournal[0]?.hash ?? null;
    const createdAt = new Date().toISOString();
    const canonical = JSON.stringify({ action, resource, outcome, resourceId: options.resourceId, userId, metadata, previousHash, timestamp: createdAt });
    const hash = createHash("sha256").update(canonical).digest("hex");
    memoryJournal.unshift({
      id: hash.slice(0, 16),
      action,
      resource,
      outcome,
      resourceId: options.resourceId,
      userId,
      actorId: options.actor?.id,
      actorRole: options.actor?.role,
      createdAt,
      hash,
    });
    memoryJournal.length = Math.min(memoryJournal.length, MEMORY_LIMIT);
    return;
  }

  const previous = await db().auditEvent.findFirst({ orderBy: { createdAt: "desc" }, select: { hash: true } });
  const canonical = JSON.stringify({ action, resource, outcome, resourceId: options.resourceId, userId, metadata, previousHash: previous?.hash || null, timestamp: new Date().toISOString() });
  const hash = createHash("sha256").update(canonical).digest("hex");
  // `userId` est une clé étrangère : un acteur absent de la table (compte de
  // démonstration non semé) reste tracé dans les métadonnées.
  const known = userId ? await db().user.findUnique({ where: { id: userId }, select: { id: true } }) : null;
  await db().auditEvent.create({
    data: {
      action,
      resource,
      outcome,
      resourceId: options.resourceId,
      userId: known?.id,
      metadata: metadata as object | undefined,
      previousHash: previous?.hash,
      hash,
    },
  });
}

/** Derniers événements du journal en mémoire (mode démonstration sans base). */
export function memoryAuditJournal(limit = 25): AuditRecord[] {
  return memoryJournal.slice(0, limit);
}
