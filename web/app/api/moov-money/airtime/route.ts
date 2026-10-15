import { NextRequest, NextResponse } from "next/server";
import { purchaseAirtime } from "../../../../lib/server/moov-money";
import { requireConfirmedCustomer } from "../../../../lib/server/payments";
import { errorResponse, parseBody } from "../../../../lib/server/route";
import { airtimeSchema } from "../../../../lib/schemas/payments";

export async function POST(request: NextRequest) {
  try {
    const input = await parseBody(request, airtimeSchema);
    const { user } = await requireConfirmedCustomer(
      request,
      { type: "airtime", amount: input.amount, recipient: input.recipient },
      input.confirmationToken,
      input.customerId,
    );
    const receipt = await purchaseAirtime(user.phone, {
      recipient: input.recipient,
      amount: input.amount,
      product: input.product,
      recipientName: input.recipientName,
      confirmationToken: input.confirmationToken as string,
      idempotencyKey: input.idempotencyKey,
    });
    return NextResponse.json(receipt, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
