import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "../../../../lib/server/admin";
import { reviewKycApplication } from "../../../../lib/server/kyc";
import { errorResponse, parseBody } from "../../../../lib/server/route";
import { reviewKycSchema } from "../../../../lib/schemas/identity";

export async function PATCH(request: NextRequest) {
  try {
    await requireAdmin(request);
    const input = await parseBody(request, reviewKycSchema);
    return NextResponse.json(await reviewKycApplication(input.applicationId, input.status, input.note));
  } catch (error) {
    return errorResponse(error);
  }
}
