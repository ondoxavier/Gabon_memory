import { NextRequest, NextResponse } from "next/server";
import { sessionUser } from "../../../../lib/server/auth";
import { PROVISIONAL_USERS } from "../../../../lib/provisional-users";
import { isSuperAdmin } from "../../../../lib/server/super-admin";

/**
 * Identité de la session pour l'interface. Le rôle est relu côté serveur ; le
 * drapeau super administrateur n'est vrai que pour un ADMIN porteur du jeton
 * dédié.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await sessionUser(request);
    if (!user) return NextResponse.json({ authenticated: false }, { status: 401 });
    const provisional = Object.values(PROVISIONAL_USERS).find((u) => u.id === user.id);
    const superAdmin = user.role === "ADMIN" && (await isSuperAdmin(request, user.id));
    return NextResponse.json(
      {
        authenticated: true,
        superAdmin,
        role: user.role,
        user: provisional
          ? {
              id: provisional.id,
              displayName: provisional.displayName,
              phone: provisional.phone,
              phoneE164: provisional.phoneE164,
              locale: provisional.locale,
              initials: provisional.initials,
              role: user.role,
            }
          : {
              id: user.id,
              displayName: user.displayName || user.phone,
              phone: user.phone,
              initials: "MA",
              locale: "fr",
              role: user.role,
            },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json({ authenticated: false, error: "Session invalide" }, { status: 401 });
  }
}
