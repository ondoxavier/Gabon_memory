import { NextRequest, NextResponse } from "next/server";
import { authenticatedUser } from "../../../lib/server/auth";
import { getPersonalizedOffers, subscribeToOffer } from "../../../lib/server/crm";
import { errorResponse, parseBody, requestedCustomerId } from "../../../lib/server/route";
import { subscribeOfferSchema } from "../../../lib/schemas/account";

export async function GET(request: NextRequest) {
  try {
    const user = await authenticatedUser(request, requestedCustomerId(request));
    return NextResponse.json(await getPersonalizedOffers(user.phone));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const input = await parseBody(request, subscribeOfferSchema);
    const user = await authenticatedUser(request, input.customerId);
    return NextResponse.json(await subscribeToOffer(user.phone, input.offerId), { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
