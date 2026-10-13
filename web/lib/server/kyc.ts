import type { KycStatus } from "@prisma/client";
import { apiFetch } from "./http";
import { db, hasDatabase } from "./db";
import { audit } from "./audit";
import { notify } from "./notifications";
import { liveEndpoint, liveHeaders, requireMode } from "./providers";
import { DomainError } from "./route";
import { SANDBOX_DATASET, sandboxAccountSeed } from "../sandbox-dataset";
import type { UserRole } from "../provisional-users";

const DOMAIN = "kyc" as const;

export type KycSubmission = {
  customerId: string;
  documentType: string;
  identityFileName: string;
  identityMimeType?: string;
  identityStorageKey?: string;
  addressFileName: string;
  addressMimeType?: string;
  addressStorageKey?: string;
  addressSha256?: string;
  ocrText?: string;
  confidence?: number;
  sha256?: string;
  extractedData?: Record<string, unknown>;
};

export type KycEventView = { status: string; note: string | null; createdAt: string };

export type KycApplicationView = {
  id: string;
  reference: string;
  status: string;
  documentType: string;
  confidence: number | null;
  extractedData: Record<string, unknown> | null;
  reviewNote: string | null;
  createdAt: string;
  updatedAt: string;
  documents: { kind: string; fileName: string; createdAt: string }[];
  events: KycEventView[];
  simulated: boolean;
};

export const KYC_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Brouillon",
  OCR_COMPLETE: "Pièce analysée",
  PENDING_REVIEW: "En cours de vérification",
  APPROVED: "Identité vérifiée",
  REJECTED: "Dossier refusé",
  ACTION_REQUIRED: "Complément demandé",
};

function reference() {
  return `KYC-${Date.now().toString().slice(-8)}`;
}

type ApplicationRecord = {
  id: string;
  reference: string;
  status: KycStatus;
  documentType: string;
  confidence: number | null;
  extractedData: unknown;
  reviewNote: string | null;
  createdAt: Date;
  updatedAt: Date;
  documents?: { kind: string; fileName: string; createdAt: Date }[];
  events?: { status: KycStatus; note: string | null; createdAt: Date }[];
};

function toView(application: ApplicationRecord, simulated: boolean): KycApplicationView {
  return {
    id: application.id,
    reference: application.reference,
    status: application.status,
    documentType: application.documentType,
    confidence: application.confidence,
    extractedData: (application.extractedData as Record<string, unknown> | null) ?? null,
    reviewNote: application.reviewNote,
    createdAt: application.createdAt.toISOString(),
    updatedAt: application.updatedAt.toISOString(),
    documents: (application.documents ?? []).map((document) => ({
      kind: document.kind,
      fileName: document.fileName,
      createdAt: document.createdAt.toISOString(),
    })),
    events: (application.events ?? []).map((event) => ({
      status: event.status,
      note: event.note,
      createdAt: event.createdAt.toISOString(),
    })),
    simulated,
  };
}

/**
 * Dossiers et décisions du mode démonstration sans base : comme le
 * portefeuille simulé, une projection en mémoire du processus. Elle rend la
 * revue d'identité démontrable sur un poste sans Postgres ; avec
 * `DATABASE_URL`, la base fait foi.
 */
const memoryApplications = new Map<string, KycApplicationView & { customerPhone: string; customerName: string }>();

function seedApplication(customerId: string, simulated: boolean): KycApplicationView | null {
  const seed = sandboxAccountSeed(customerId);
  if (!seed) return null;
  const stored = memoryApplications.get(seed.phone);
  if (stored) {
    const { customerPhone: _phone, customerName: _name, ...view } = stored;
    return { ...view, simulated };
  }
  if (!seed.kyc) return null;
  const createdAt = new Date(Date.now() - seed.kyc.ageHours * 3600 * 1000);
  return {
    id: seed.kyc.reference,
    reference: seed.kyc.reference,
    status: seed.kyc.status,
    documentType: seed.kyc.documentType,
    confidence: seed.kyc.confidence,
    extractedData: null,
    reviewNote: null,
    createdAt: createdAt.toISOString(),
    updatedAt: createdAt.toISOString(),
    documents: [],
    events: seed.kyc.events.map((event) => ({
      status: event.status,
      note: event.note,
      createdAt: new Date(Date.now() - event.ageHours * 3600 * 1000).toISOString(),
    })),
    simulated,
  };
}

function rememberApplication(customerPhone: string, view: KycApplicationView) {
  const seed = sandboxAccountSeed(customerPhone);
  memoryApplications.set(seed?.phone ?? customerPhone, { ...view, customerPhone: seed?.phone ?? customerPhone, customerName: seed?.displayName ?? "Client Moov Money" });
}

/** Réservé aux tests : oublie les dossiers et décisions du mode démonstration. */
export function resetMemoryKyc() {
  memoryApplications.clear();
}

/** Dossiers en attente de revue du mode démonstration (tableau de bord sans base). */
export function memoryPendingKyc() {
  return SANDBOX_DATASET.accounts
    .map((account) => {
      const view = seedApplication(account.phone, true);
      return view ? { view, customer: account.displayName } : null;
    })
    .filter((entry): entry is { view: KycApplicationView; customer: string } => Boolean(entry && entry.view.status === "PENDING_REVIEW"))
    .map(({ view, customer }) => ({
      id: view.id,
      reference: view.reference,
      documentType: view.documentType,
      confidence: view.confidence,
      customer,
      createdAt: view.createdAt,
    }));
}

/** Statut d'identité seul, pour la fiche minimisée d'un conseiller. */
export async function kycStatusFor(customerPhone: string): Promise<string | null> {
  try {
    return (await getKycApplication(customerPhone))?.status ?? null;
  } catch {
    return null;
  }
}

export async function submitKyc(input: KycSubmission): Promise<KycApplicationView> {
  const mode = requireMode(DOMAIN);
  const ref = reference();

  if (mode === "live") {
    await apiFetch("KYC", liveEndpoint(DOMAIN, "/applications"), {
      method: "POST",
      headers: liveHeaders(DOMAIN),
      body: JSON.stringify(input),
    }, 20000);
  }

  if (!hasDatabase()) {
    const now = new Date().toISOString();
    const view: KycApplicationView = {
      id: ref,
      reference: ref,
      status: "PENDING_REVIEW",
      documentType: input.documentType,
      confidence: input.confidence ?? null,
      extractedData: input.extractedData ?? null,
      reviewNote: null,
      createdAt: now,
      updatedAt: now,
      documents: [
        { kind: "identity", fileName: input.identityFileName, createdAt: now },
        { kind: "address", fileName: input.addressFileName, createdAt: now },
      ],
      events: [{ status: "PENDING_REVIEW", note: "Dossier soumis, en attente de revue.", createdAt: now }],
      simulated: mode === "sandbox",
    };
    rememberApplication(input.customerId, view);
    return view;
  }

  const user = await db().user.upsert({ where: { phone: input.customerId }, update: {}, create: { phone: input.customerId } });
  const application = await db().kycApplication.create({
    data: {
      reference: ref,
      status: "PENDING_REVIEW",
      documentType: input.documentType,
      extractedData: input.extractedData as object | undefined,
      confidence: input.confidence,
      userId: user.id,
      documents: {
        create: [
          { kind: "identity", fileName: input.identityFileName, mimeType: input.identityMimeType || "image/unknown", sha256: input.sha256 || "pending", storageKey: input.identityStorageKey, ocrText: input.ocrText },
          { kind: "address", fileName: input.addressFileName, mimeType: input.addressMimeType || "application/unknown", sha256: input.addressSha256 || "pending", storageKey: input.addressStorageKey },
        ],
      },
      events: { create: [{ status: "PENDING_REVIEW", note: "Dossier soumis, en attente de revue par un agent." }] },
    },
    include: { documents: true, events: { orderBy: { createdAt: "asc" } } },
  });

  await audit("kyc.submit", "kyc_application", "success", { userId: user.id, resourceId: application.id, metadata: { reference: ref } });
  await notify(input.customerId, {
    type: "kyc",
    title: "Dossier d’identité reçu",
    body: `Référence ${ref}. La vérification prend en général moins de 24 heures.`,
    link: "/kyc",
    severity: "info",
  });

  return toView(application, mode === "sandbox");
}

export async function getKycApplication(customerId: string): Promise<KycApplicationView | null> {
  const mode = requireMode(DOMAIN);
  if (!hasDatabase()) return seedApplication(customerId, mode === "sandbox");
  const user = await db().user.findUnique({ where: { phone: customerId }, select: { id: true } });
  if (!user) return null;
  const application = await db().kycApplication.findFirst({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    include: { documents: true, events: { orderBy: { createdAt: "asc" } } },
  });
  return application ? toView(application, mode === "sandbox") : null;
}

export type KycReviewer = { id: string; role: UserRole };

export async function reviewKycApplication(applicationId: string, status: KycStatus, note: string, actor: KycReviewer) {
  requireMode(DOMAIN);
  if (!hasDatabase()) {
    const account = SANDBOX_DATASET.accounts.find((entry) => seedApplication(entry.phone, true)?.id === applicationId);
    const current = account ? seedApplication(account.phone, true) : null;
    if (!account || !current) throw new DomainError("Dossier d’identité introuvable.", 404);
    const now = new Date().toISOString();
    const view: KycApplicationView = {
      ...current,
      status,
      reviewNote: note,
      updatedAt: now,
      events: [...current.events, { status, note, createdAt: now }],
    };
    rememberApplication(account.phone, view);
    await audit("kyc.review", "kyc_application", status.toLowerCase(), { actor, resourceId: view.id, metadata: { reference: view.reference } });
    await notify(account.phone, {
      type: "kyc",
      title: `Dossier ${view.reference} : ${KYC_STATUS_LABELS[status] ?? status}`,
      body: note,
      link: "/kyc",
      severity: status === "APPROVED" ? "success" : status === "REJECTED" ? "critical" : "warning",
    });
    return view;
  }
  const application = await db().kycApplication.update({
    where: { id: applicationId },
    data: { status, reviewNote: note, reviewedAt: new Date(), events: { create: [{ status, note }] } },
    include: { user: { select: { phone: true } }, documents: true, events: { orderBy: { createdAt: "asc" } } },
  });
  // L'acteur est tracé ; la note de revue, qui peut décrire la pièce, reste hors du journal.
  await audit("kyc.review", "kyc_application", status.toLowerCase(), { actor, resourceId: application.id, metadata: { reference: application.reference } });
  await notify(application.user.phone, {
    type: "kyc",
    title: `Dossier ${application.reference} : ${KYC_STATUS_LABELS[status] ?? status}`,
    body: note,
    link: "/kyc",
    severity: status === "APPROVED" ? "success" : status === "REJECTED" ? "critical" : "warning",
  });
  return toView(application, false);
}
