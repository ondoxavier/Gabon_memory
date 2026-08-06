import { NextRequest, NextResponse } from "next/server";
import { authenticatedUser } from "../../../lib/server/auth";
import { runDiagnostic } from "../../../lib/server/diagnostics";
import { clientKey, rateLimit } from "../../../lib/server/rate-limit";
import { DomainError, errorResponse, parseBody } from "../../../lib/server/route";
import { diagnosticSchema } from "../../../lib/schemas/support";

export async function POST(request: NextRequest) {
  try {
    const limit = rateLimit(`diagnostic:${clientKey(request)}`, 10, 60_000);
    if (!limit.allowed) throw new DomainError("Trop de diagnostics successifs.", 429);
    const input = await parseBody(request, diagnosticSchema);
    const user = await authenticatedUser(request, input.customerId);
    return NextResponse.json(await runDiagnostic(user.phone, input.kind, input.reference));
  } catch (error) {
    return errorResponse(error);
  }
}
