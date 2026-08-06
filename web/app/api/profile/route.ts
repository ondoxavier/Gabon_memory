import { NextRequest, NextResponse } from "next/server";
import { authenticatedUser } from "../../../lib/server/auth";
import { audit } from "../../../lib/server/audit";
import { db, hasDatabase } from "../../../lib/server/db";
import { DomainError, errorResponse, parseBody, requestedCustomerId } from "../../../lib/server/route";
import { updateProfileSchema } from "../../../lib/schemas/account";
import { sandboxAccountSeed } from "../../../lib/sandbox-dataset";

export async function GET(request: NextRequest) {
  try {
    const user = await authenticatedUser(request, requestedCustomerId(request));
    if (!hasDatabase()) {
      const seed = sandboxAccountSeed(user.phone);
      return NextResponse.json({
        phone: user.phone,
        displayName: seed?.displayName ?? null,
        locale: seed?.locale ?? "fr",
        preferredChannel: seed?.preferredChannel ?? "voice",
        role: seed?.role ?? "CUSTOMER",
        simulated: true,
      });
    }
    const profile = await db().user.findUnique({
      where: { id: user.id },
      select: { phone: true, displayName: true, locale: true, preferredChannel: true, role: true, createdAt: true },
    });
    return NextResponse.json(profile);
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const input = await parseBody(request, updateProfileSchema);
    const user = await authenticatedUser(request, input.customerId);
    const data = {
      ...(input.displayName ? { displayName: input.displayName } : {}),
      ...(input.locale ? { locale: input.locale } : {}),
      ...(input.preferredChannel ? { preferredChannel: input.preferredChannel } : {}),
    };
    if (Object.keys(data).length === 0) throw new DomainError("Aucune modification à enregistrer.");
    if (!hasDatabase()) return NextResponse.json({ phone: user.phone, ...data, simulated: true });
    const updated = await db().user.update({
      where: { id: user.id },
      data,
      select: { phone: true, displayName: true, locale: true, preferredChannel: true, role: true },
    });
    await audit("profile.update", "user", "success", { userId: user.id, resourceId: user.id, metadata: data });
    return NextResponse.json(updated);
  } catch (error) {
    return errorResponse(error);
  }
}
