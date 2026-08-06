import { NextRequest, NextResponse } from "next/server";
import { authenticatedUser } from "../../../lib/server/auth";
import { listNotifications, markAllRead, unreadCount } from "../../../lib/server/notifications";
import { errorResponse, requestedCustomerId } from "../../../lib/server/route";

export async function GET(request: NextRequest) {
  try {
    const user = await authenticatedUser(request, requestedCustomerId(request));
    const items = await listNotifications(user.id, user.phone);
    return NextResponse.json({ items, unread: items.filter((item) => !item.readAt).length });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const user = await authenticatedUser(request, body.customerId);
    const updated = await markAllRead(user.id, user.phone);
    return NextResponse.json({ updated, unread: await unreadCount(user.id, user.phone) });
  } catch (error) {
    return errorResponse(error);
  }
}
