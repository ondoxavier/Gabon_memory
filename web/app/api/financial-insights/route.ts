import { NextRequest, NextResponse } from "next/server";
import { authenticatedUser } from "../../../lib/server/auth";
import { financialInsights } from "../../../lib/server/insights";
import { errorResponse, requestedCustomerId } from "../../../lib/server/route";

export async function GET(request: NextRequest) {
  try {
    const user = await authenticatedUser(request, requestedCustomerId(request));
    return NextResponse.json(await financialInsights(user.id, user.phone));
  } catch (error) {
    return errorResponse(error);
  }
}
