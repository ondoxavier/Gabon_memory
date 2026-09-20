import { NextRequest, NextResponse } from "next/server";
import { getSubscriberStatus } from "../../../../lib/server/moov-money";
import { authenticatedUser } from "../../../../lib/server/auth";
import { errorResponse, requestedCustomerId } from "../../../../lib/server/route";

/** Statut du compte mobile de l'abonné connecté (KYC opérateur en live). */
export async function GET(request: NextRequest) {
  try {
    const user = await authenticatedUser(request, requestedCustomerId(request));
    return NextResponse.json(await getSubscriberStatus(user.phone));
  } catch (error) {
    return errorResponse(error);
  }
}
