import { NextRequest, NextResponse } from "next/server";
import { authenticatedUser } from "../../../lib/server/auth";
import { moovApiEscalate } from "../../../lib/server/moov-api";
import { PROVISIONAL_USERS } from "../../../lib/provisional-users";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const user = await authenticatedUser(request).catch(() => undefined);
    const provisional = user && Object.values(PROVISIONAL_USERS).find((u) => u.id === user.id);
    const ticket = await moovApiEscalate({
      conversationId: body.conversationId,
      userId: user?.id || provisional?.id || body.userId,
      reason: body.reason,
      summary: body.summary,
    });
    return NextResponse.json(ticket, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Escalade impossible" },
      { status: 502 },
    );
  }
}
