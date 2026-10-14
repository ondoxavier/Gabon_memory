import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { changeUserRole, listUsers, requireAdmin } from "../../../../lib/server/admin";
import { errorResponse, parseBody } from "../../../../lib/server/route";

const changeRoleSchema = z.object({
  userId: z.string().trim().min(1).max(120),
  role: z.enum(["CUSTOMER", "AGENT", "ADMIN"], { message: "Rôle inconnu." }),
});

/** Comptes et rôles : lecture et changement réservés aux administrateurs. */
export async function GET(request: NextRequest) {
  try {
    const actor = await requireAdmin(request);
    return NextResponse.json({ items: await listUsers(actor) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const actor = await requireAdmin(request);
    const input = await parseBody(request, changeRoleSchema);
    return NextResponse.json(await changeUserRole(actor, input.userId, input.role));
  } catch (error) {
    return errorResponse(error);
  }
}
