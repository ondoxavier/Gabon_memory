import { NextRequest, NextResponse } from "next/server";
import { getTransactions, initiateTransfer } from "../../../../lib/server/moov-money";
import { authenticatedUser } from "../../../../lib/server/auth";
import { requireConfirmedCustomer } from "../../../../lib/server/payments";
import { errorResponse, parseBody, requestedCustomerId } from "../../../../lib/server/route";
import { transferSchema } from "../../../../lib/schemas/payments";

export async function GET(request: NextRequest) {
  try {
    const user = await authenticatedUser(request, requestedCustomerId(request));
    return NextResponse.json(await getTransactions(user.phone));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const input = await parseBody(request, transferSchema);
    const { user } = await requireConfirmedCustomer(
      request,
      { type: "transfer", amount: input.amount, recipient: input.recipient },
      input.confirmationToken,
      input.customerId,
    );
    const receipt = await initiateTransfer(user.phone, {
      recipient: input.recipient,
      recipientName: input.recipientName,
      amount: input.amount,
      channel: input.channel || "app",
      confirmationToken: input.confirmationToken as string,
      idempotencyKey: input.idempotencyKey,
    });
    return NextResponse.json(receipt, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
