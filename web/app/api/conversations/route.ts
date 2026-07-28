import { NextRequest, NextResponse } from "next/server";
import { authenticatedUser } from "../../../lib/server/auth";
import { moovApiBase, moovApiConversation, moovApiConversations } from "../../../lib/server/moov-api";
import { PROVISIONAL_USERS } from "../../../lib/provisional-users";

export async function GET(request: NextRequest) {
  try {
    const user = await authenticatedUser(request).catch(() => undefined);
    const provisional = user && Object.values(PROVISIONAL_USERS).find((u) => u.id === user.id);
    const userId = user?.id || provisional?.id;
    const id = request.nextUrl.searchParams.get("id");
    if (id) {
      const data = await moovApiConversation(id);
      return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
    }
    const data = await moovApiConversations(userId);
    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Historique indisponible", api: moovApiBase() },
      { status: 502 },
    );
  }
}
