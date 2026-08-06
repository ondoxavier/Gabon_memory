import { NextRequest, NextResponse } from "next/server";
import { authenticatedUser } from "../../../../lib/server/auth";
import { audit } from "../../../../lib/server/audit";
import { db, hasDatabase } from "../../../../lib/server/db";
import { DomainError, errorResponse, parseBody, requestedCustomerId } from "../../../../lib/server/route";
import { revokeDeviceSchema } from "../../../../lib/schemas/account";
import { securityOverview } from "../../../../lib/server/security";

export async function GET(request: NextRequest) {
  try {
    const user = await authenticatedUser(request, requestedCustomerId(request));
    const overview = await securityOverview(user);
    return NextResponse.json({ items: overview.devices, simulated: overview.simulated });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const input = await parseBody(request, revokeDeviceSchema);
    const user = await authenticatedUser(request);
    if (!hasDatabase()) throw new DomainError("La révocation d’un appareil nécessite une base de données.", 503);
    const active = await db().webAuthnCredential.count({ where: { userId: user.id, revokedAt: null } });
    if (active <= 1) throw new DomainError("Ajoutez une autre passkey avant de révoquer la dernière.", 409);
    const result = await db().webAuthnCredential.updateMany({
      where: { id: input.credentialId, userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (!result.count) throw new DomainError("Appareil introuvable.", 404);
    await audit("webauthn.revoke", "credential", "success", { userId: user.id, resourceId: input.credentialId });
    return NextResponse.json({ revoked: true });
  } catch (error) {
    return errorResponse(error);
  }
}
