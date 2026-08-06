import { NextRequest, NextResponse } from "next/server";
import { payBill } from "../../../../lib/server/moov-money";
import { requireConfirmedCustomer } from "../../../../lib/server/payments";
import { errorResponse, parseBody } from "../../../../lib/server/route";
import { billSchema } from "../../../../lib/schemas/payments";

export async function POST(request: NextRequest) {
  try {
    const input = await parseBody(request, billSchema);
    const { user } = await requireConfirmedCustomer(
      request,
      { type: "bill", amount: input.amount, provider: input.provider, reference: input.reference },
      input.confirmationToken,
      input.customerId,
    );
    const receipt = await payBill(user.phone, {
      provider: input.provider,
      reference: input.reference,
      amount: input.amount,
      confirmationToken: input.confirmationToken as string,
      idempotencyKey: input.idempotencyKey,
    });
    return NextResponse.json(receipt, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
