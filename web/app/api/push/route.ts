import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticatedUser } from "../../../lib/server/auth";
import { errorResponse } from "../../../lib/server/route";
import {
  countSubscriptions,
  pushEnabled,
  pushPublicKey,
  removeSubscription,
  saveSubscription,
} from "../../../lib/server/push";

/**
 * Le client a besoin de la clé publique VAPID avant de pouvoir s'abonner :
 * elle est publique par nature, mais servie ici pour éviter de la figer dans
 * le bundle et pour signaler d'un même appel si le canal est disponible.
 */
const subscriptionSchema = z.object({
  subscription: z.object({
    endpoint: z.url().max(2000),
    keys: z.object({
      p256dh: z.string().min(1).max(255),
      auth: z.string().min(1).max(255),
    }),
  }),
});

const unsubscribeSchema = z.object({ endpoint: z.url().max(2000) });

export async function GET(request: NextRequest) {
  try {
    const user = await authenticatedUser(request);
    return NextResponse.json({
      enabled: pushEnabled(),
      publicKey: pushEnabled() ? pushPublicKey() : null,
      devices: await countSubscriptions(user.id),
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await authenticatedUser(request);
    if (!pushEnabled()) {
      return NextResponse.json({ error: "Le push web n'est pas configuré sur cet environnement." }, { status: 503 });
    }
    const { subscription } = subscriptionSchema.parse(await request.json());
    await saveSubscription(user.id, subscription, request.headers.get("user-agent") ?? undefined);
    return NextResponse.json({ subscribed: true, devices: await countSubscriptions(user.id) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const user = await authenticatedUser(request);
    const { endpoint } = unsubscribeSchema.parse(await request.json());
    await removeSubscription(user.id, endpoint);
    return NextResponse.json({ subscribed: false, devices: await countSubscriptions(user.id) });
  } catch (error) {
    return errorResponse(error);
  }
}
