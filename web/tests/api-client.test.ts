import { afterEach, describe, expect, it, vi } from "vitest";
import { apiRequest } from "../lib/api-client";

/**
 * Régression recette UX — « Retry UI non démontré ».
 * Vérifie que apiRequest() classe correctement les erreurs réseau/serveur comme
 * réessayables, respecte l'en-tête Retry-After, et borne une requête bloquée
 * par un timeout plutôt que d'attendre indéfiniment.
 */
describe("apiRequest — timeout et classification des erreurs réessayables", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("marque une erreur 503 avec Retry-After comme réessayable et convertit le délai en ms", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ error: "Service momentanément indisponible." }), {
        status: 503,
        headers: { "content-type": "application/json", "retry-after": "5" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await apiRequest("/api/moov-money/transactions");
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("unreachable");
    expect(result.status).toBe(503);
    expect(result.retryable).toBe(true);
    expect(result.retryAfterMs).toBe(5000);
  });

  it("marque une erreur 429 comme réessayable et une erreur 400 (validation) comme non réessayable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: "Trop de requêtes." }), { status: 429 })),
    );
    const tooMany = await apiRequest("/api/tickets");
    if (tooMany.ok) throw new Error("unreachable");
    expect(tooMany.retryable).toBe(true);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: "Numéro invalide" }), { status: 400 })),
    );
    const invalid = await apiRequest("/api/tickets");
    if (invalid.ok) throw new Error("unreachable");
    expect(invalid.retryable).toBe(false);
  });

  it("convertit une requête qui dépasse le timeout en erreur réessayable 504, sans attendre indéfiniment", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
      })),
    );

    const result = await apiRequest("/api/moov-money/balance", {}, 20);
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("unreachable");
    expect(result.status).toBe(504);
    expect(result.retryable).toBe(true);
  });

  it("marque une erreur réseau (fetch qui rejette) comme réessayable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    const result = await apiRequest("/api/moov-money/balance");
    if (result.ok) throw new Error("unreachable");
    expect(result.status).toBe(0);
    expect(result.retryable).toBe(true);
  });
});
