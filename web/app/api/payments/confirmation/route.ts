import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticatedUser } from "../../../../lib/server/auth";
import { hasEnrolledPasskey, issueDemoConfirmation, issueDemoPinConfirmation, type OperationContext } from "../../../../lib/server/payments";
import { errorResponse, parseBody } from "../../../../lib/server/route";
import { BILL_PROVIDERS } from "../../../../lib/schemas/payments";
import { customerId, gabonPhone, xafAmount } from "../../../../lib/schemas/common";
import { modeFor } from "../../../../lib/server/providers";

const contextSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("transfer"), amount: xafAmount, recipient: gabonPhone }),
  z.object({ type: z.literal("airtime"), amount: xafAmount, recipient: gabonPhone }),
  z.object({ type: z.literal("bill"), amount: xafAmount, provider: z.enum(BILL_PROVIDERS), reference: z.string().trim().min(4).max(40) }),
  z.object({ type: z.literal("cash_out"), amount: xafAmount, agencyId: z.string().trim().min(3).max(64) }),
]);

const requestSchema = z.object({
  operation: contextSchema,
  code: z.string().trim().optional(),
  pin: z.string().trim().optional(),
  customerId,
});

/** Indique au client quel second facteur présenter avant une opération de paiement. */
export async function GET(request: NextRequest) {
  try {
    const user = await authenticatedUser(request, request.nextUrl.searchParams.get("customerId") || "demo-user");
    const passkey = await hasEnrolledPasskey(user.id);
    return NextResponse.json({
      method: passkey ? "webauthn" : modeFor("money") === "sandbox" ? "demo-code" : "webauthn",
      passkeyEnrolled: passkey,
      simulated: modeFor("money") === "sandbox",
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const input = await parseBody(request, requestSchema);
    const user = await authenticatedUser(request, input.customerId);
    const token = input.pin
      ? await issueDemoPinConfirmation(user, input.operation as OperationContext, input.pin)
      : await issueDemoConfirmation(user, input.operation as OperationContext, input.code ?? "");
    return NextResponse.json({
      confirmationToken: token,
      method: input.pin ? "ussd-pin" : "demo-code",
      expiresInSeconds: 120,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
