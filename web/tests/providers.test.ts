import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { liveVariables, modeFor, providerSummary, requireMode, sandboxEnabled, ProviderUnavailableError } from "../lib/server/providers";

const KEYS = [
  "MOOV_SANDBOX",
  "MOOV_MONEY_API_URL",
  "MOOV_MONEY_USERNAME",
  "MOOV_MONEY_PASSWORD",
  "MOOV_MONEY_PROVIDER",
  "CRM_API_URL",
  "MOOV_CRM_PROVIDER",
] as const;

let snapshot: Record<string, string | undefined>;

beforeEach(() => {
  snapshot = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
  KEYS.forEach((key) => delete process.env[key]);
});

afterEach(() => {
  vi.unstubAllEnvs();
  KEYS.forEach((key) => {
    const value = snapshot[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  });
});

describe("résolution du provider de domaine", () => {
  it("choisit live dès que l’URL et les identifiants marchands Moov Money sont fournis", () => {
    process.env.MOOV_MONEY_API_URL = "https://api.moov.example/UssdPush?wsdl";
    process.env.MOOV_MONEY_USERNAME = "marchand";
    process.env.MOOV_MONEY_PASSWORD = "secret";
    expect(modeFor("money")).toBe("live");
  });

  it("reste en sandbox si un identifiant obligatoire du domaine manque", () => {
    process.env.MOOV_MONEY_API_URL = "https://api.moov.example/UssdPush?wsdl";
    process.env.MOOV_MONEY_USERNAME = "marchand";
    process.env.MOOV_SANDBOX = "1";
    expect(modeFor("money")).toBe("sandbox");
  });

  it("liste les variables attendues pour ouvrir chaque domaine", () => {
    expect(liveVariables("money")).toEqual(["MOOV_MONEY_API_URL", "MOOV_MONEY_USERNAME", "MOOV_MONEY_PASSWORD"]);
    expect(liveVariables("crm")).toEqual(["CRM_API_URL"]);
  });

  it("désactive un domaine forcé en live sans identifiants plutôt que de simuler", () => {
    process.env.MOOV_MONEY_PROVIDER = "live";
    process.env.MOOV_SANDBOX = "1";
    expect(modeFor("money")).toBe("disabled");
  });

  it("laisse la variable explicite l’emporter sur les identifiants présents", () => {
    process.env.CRM_API_URL = "https://crm.example";
    process.env.MOOV_CRM_PROVIDER = "sandbox";
    expect(modeFor("crm")).toBe("sandbox");
  });

  it("n’active jamais le mode démonstration en production sans opt-in explicite", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(sandboxEnabled()).toBe(false);
    expect(modeFor("money")).toBe("disabled");
    expect(() => requireMode("money")).toThrow(ProviderUnavailableError);
  });

  it("active le mode démonstration en production quand MOOV_SANDBOX est posé", () => {
    vi.stubEnv("NODE_ENV", "production");
    process.env.MOOV_SANDBOX = "1";
    expect(modeFor("money")).toBe("sandbox");
  });

  it("expose l’état de tous les domaines pour l’administration", () => {
    process.env.MOOV_SANDBOX = "1";
    const summary = providerSummary();
    expect(Object.keys(summary)).toEqual(["money", "crm", "ticketing", "kyc", "sms", "notifications"]);
    expect(new Set(Object.values(summary))).toEqual(new Set(["sandbox"]));
  });
});
