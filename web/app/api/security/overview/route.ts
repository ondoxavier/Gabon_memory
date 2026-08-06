import { NextRequest, NextResponse } from "next/server";
import { authenticatedUser } from "../../../../lib/server/auth";
import { securityOverview } from "../../../../lib/server/security";
import { errorResponse, requestedCustomerId } from "../../../../lib/server/route";

export async function GET(request: NextRequest) {
  try {
    const user = await authenticatedUser(request, requestedCustomerId(request));
    return NextResponse.json(await securityOverview(user));
  } catch (error) {
    return errorResponse(error);
  }
}
