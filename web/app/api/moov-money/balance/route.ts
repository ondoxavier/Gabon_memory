import { NextRequest, NextResponse } from "next/server";
import { getBalance } from "../../../../lib/server/moov-money";
import { authenticatedUser } from "../../../../lib/server/auth";
import { errorResponse, requestedCustomerId } from "../../../../lib/server/route";

export async function GET(request: NextRequest) {
  try {
    const user = await authenticatedUser(request, requestedCustomerId(request));
    return NextResponse.json(await getBalance(user.phone));
  } catch (error) {
    return errorResponse(error);
  }
}
