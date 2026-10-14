import { beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { createLiveToken, createSessionToken, createSuperAdminToken, sessionCookie, superAdminCookie } from "../lib/server/session";
import { isSuperAdmin, requireSuperAdmin, superAdminCodeMatches } from "../lib/server/super-admin";
import { SANDBOX_DATASET } from "../lib/sandbox-dataset";

/** Le super administrateur exige le rôle ADMIN : le compte de démonstration administrateur sert de référence. */
const USER = SANDBOX_DATASET.accounts.find((account) => account.role === "ADMIN")!.id;
const CUSTOMER = SANDBOX_DATASET.accounts.find((account) => account.role === "CUSTOMER")!.id;

beforeEach(() => {
  delete process.env.DATABASE_URL;
  process.env.SESSION_SECRET = "test-secret-that-is-longer-than-thirty-two-characters";
  process.env.SUPER_ADMIN_CODE = "CODE-TEST-42";
});

function request(cookies: Record<string, string>) {
  const header = Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; ");
  return new NextRequest("http://localhost/api/superadmin/overview", { headers: { cookie: header } });
}

describe("espace super administrateur", () => {
  it("compare le code confidentiel et refuse tout code quand il n'est pas configuré", () => {
    expect(superAdminCodeMatches("CODE-TEST-42")).toBe(true);
    expect(superAdminCodeMatches(" CODE-TEST-42 ")).toBe(true);
    expect(superAdminCodeMatches("CODE-TEST-43")).toBe(false);
    expect(superAdminCodeMatches("")).toBe(false);
    delete process.env.SUPER_ADMIN_CODE;
    expect(superAdminCodeMatches("")).toBe(false);
  });

  it("n'accepte que le jeton super administrateur du même utilisateur", async () => {
    const session = await createSessionToken(USER);
    const mine = await createSuperAdminToken(USER);
    const other = await createSuperAdminToken("u-2");
    const live = await createLiveToken(USER);
    expect(await isSuperAdmin(request({ [superAdminCookie.name]: mine }), USER)).toBe(true);
    expect(await isSuperAdmin(request({ [superAdminCookie.name]: other }), USER)).toBe(false);
    expect(await isSuperAdmin(request({ [superAdminCookie.name]: live }), USER)).toBe(false);
    expect(await isSuperAdmin(request({}), USER)).toBe(false);
    // Un client connecté sans le jeton dédié est refusé (403), un visiteur anonyme aussi (401).
    await expect(requireSuperAdmin(request({ [sessionCookie.name]: session }))).rejects.toMatchObject({ status: 403 });
    await expect(requireSuperAdmin(request({}))).rejects.toMatchObject({ status: 401 });
    expect(await requireSuperAdmin(request({ [sessionCookie.name]: session, [superAdminCookie.name]: mine }))).toMatchObject({ id: USER });
  });

  it("refuse le jeton super administrateur à un compte qui n'a pas le rôle ADMIN", async () => {
    const session = await createSessionToken(CUSTOMER);
    const token = await createSuperAdminToken(CUSTOMER);
    expect(await isSuperAdmin(request({ [superAdminCookie.name]: token }), CUSTOMER)).toBe(true);
    await expect(requireSuperAdmin(request({ [sessionCookie.name]: session, [superAdminCookie.name]: token }))).rejects.toMatchObject({ status: 403 });
  });
});
