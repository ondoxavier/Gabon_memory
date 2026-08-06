import { NextRequest, NextResponse } from "next/server";
import { adminOverview, requireAdmin } from "../../../../lib/server/admin";
import { errorResponse } from "../../../../lib/server/route";

export async function GET(request: NextRequest) {
  try {
    await requireAdmin(request);
    return NextResponse.json(await adminOverview());
  } catch (error) {
    return errorResponse(error);
  }
}
