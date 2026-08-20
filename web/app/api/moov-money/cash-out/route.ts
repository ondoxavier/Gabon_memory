import { NextRequest, NextResponse } from "next/server";
import { cashOut } from "../../../../lib/server/moov-money";
import { requireConfirmedCustomer } from "../../../../lib/server/payments";
import { errorResponse, parseBody } from "../../../../lib/server/route";
import { cashOutSchema } from "../../../../lib/schemas/payments";

export async function POST(request: NextRequest) {
  try {
    const input = await parseBody(request, cashOutSchema);
    const { user } = await requireConfirmedCustomer(
      request,
      { type: "cash_out", amount: input.amount, agencyId: input.agencyId },
      input.confirmationToken,
      input.customerId,
    );
    const receipt = await cashOut(user.phone, {
      agencyId: input.agencyId,
      agencyName: input.agencyName,
      amount: input.amount,
      confirmationToken: input.confirmationToken as string,
      idempotencyKey: input.idempotencyKey,
    });
    return NextResponse.json(receipt, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
