import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { AuthenticationError } from "./auth";
import { IntegrationError } from "./http";
import { ProviderUnavailableError } from "./providers";
import { SandboxAccountError } from "./sandbox/ledger";
import { formatIssues } from "../schemas/common";

export class DomainError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
    this.name = "DomainError";
  }
}

/**
 * Traduit une erreur en réponse HTTP. Chaque famille d'erreur a un statut
 * dédié pour que le client distingue une saisie invalide (400) d'un service
 * non provisionné (503).
 */
export function errorResponse(error: unknown) {
  if (error instanceof z.ZodError) {
    return NextResponse.json({ error: "Requête invalide.", issues: formatIssues(error) }, { status: 400 });
  }
  if (error instanceof AuthenticationError) {
    return NextResponse.json({ error: error.message }, { status: 401 });
  }
  if (error instanceof ProviderUnavailableError) {
    return NextResponse.json({ error: error.message, domain: error.domain }, { status: 503 });
  }
  if (error instanceof SandboxAccountError) {
    return NextResponse.json({ error: error.message }, { status: 422 });
  }
  if (error instanceof IntegrationError) {
    return NextResponse.json({ error: error.message, service: error.service }, { status: error.status >= 400 ? error.status : 502 });
  }
  if (error instanceof DomainError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error("erreur non gérée", error);
  return NextResponse.json({ error: error instanceof Error ? error.message : "Erreur inattendue." }, { status: 500 });
}

export async function parseBody<T extends z.ZodTypeAny>(request: NextRequest, schema: T): Promise<z.infer<T>> {
  const raw = await request.json().catch(() => ({}));
  return schema.parse(raw);
}

export function parseQuery<T extends z.ZodTypeAny>(request: NextRequest, schema: T): z.infer<T> {
  return schema.parse(Object.fromEntries(request.nextUrl.searchParams.entries()));
}

/** Numéro utilisé comme identifiant client par les adaptateurs de domaine. */
export function requestedCustomerId(request: NextRequest, fallback?: string) {
  return fallback || request.nextUrl.searchParams.get("customerId") || "demo-user";
}
