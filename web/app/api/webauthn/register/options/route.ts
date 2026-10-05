import { NextRequest, NextResponse } from "next/server";
import { registrationOptions } from "../../../../../lib/server/webauthn";
import { authenticatedUser, authenticationStatus } from "../../../../../lib/server/auth";
import { normalizeGabonPhone, GABON_LOCAL_PHONE } from "../../../../../lib/provisional-users";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const user = await authenticatedUser(request, String(body.phone || ""));
    const phone = normalizeGabonPhone(user.phone);
    if (!GABON_LOCAL_PHONE.test(phone)) return NextResponse.json({ error: "Numéro invalide" }, { status: 400 });
    return NextResponse.json(await registrationOptions(phone, body.displayName));
  } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Erreur WebAuthn" }, { status: authenticationStatus(error) === 401 ? 401 : 400 }); }
}
