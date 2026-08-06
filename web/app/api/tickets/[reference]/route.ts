import { NextRequest, NextResponse } from "next/server";
import { getTicket } from "../../../../lib/server/ticketing";
import { authenticatedUser } from "../../../../lib/server/auth";
import { errorResponse, requestedCustomerId } from "../../../../lib/server/route";

export async function GET(request: NextRequest, { params }: { params: Promise<{ reference: string }> }) {
  try {
    const { reference } = await params;
    const user = await authenticatedUser(request, requestedCustomerId(request));
    return NextResponse.json(await getTicket(reference, user.phone));
  } catch (error) {
    return errorResponse(error);
  }
}
