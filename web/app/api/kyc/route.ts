import { NextRequest, NextResponse } from "next/server";
import type { PendingUpload } from "@prisma/client";
import { getKycApplication, submitKyc } from "../../../lib/server/kyc";
import { authenticatedUser } from "../../../lib/server/auth";
import { db, hasDatabase } from "../../../lib/server/db";
import { DomainError, errorResponse, parseBody, requestedCustomerId } from "../../../lib/server/route";
import { submitKycSchema } from "../../../lib/schemas/identity";

export async function GET(request: NextRequest) {
  try {
    const user = await authenticatedUser(request, requestedCustomerId(request));
    return NextResponse.json({ application: await getKycApplication(user.phone) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const input = await parseBody(request, submitKycSchema);
    const user = await authenticatedUser(request, input.customerId);

    let identityStorageKey: string | undefined;
    let addressStorageKey: string | undefined;

    if (hasDatabase()) {
      const ids = [input.identityUploadId, input.addressUploadId].filter(Boolean) as string[];
      const uploads = await db().pendingUpload.findMany({ where: { id: { in: ids }, userId: user.id, consumedAt: null } });
      const identity = uploads.find((item: PendingUpload) => item.kind === "identity" && item.id === input.identityUploadId);
      const address = uploads.find((item: PendingUpload) => item.kind === "address" && item.id === input.addressUploadId);
      if (!identity || !address || identity.sha256 !== input.sha256 || address.sha256 !== input.addressSha256) {
        throw new DomainError("Les documents ne correspondent pas à la session en cours.");
      }
      identityStorageKey = identity.storageKey || undefined;
      addressStorageKey = address.storageKey || undefined;
    }

    const application = await submitKyc({
      customerId: user.phone,
      documentType: input.documentType,
      identityFileName: input.identityFileName,
      identityMimeType: input.identityMimeType,
      identityStorageKey,
      addressFileName: input.addressFileName,
      addressMimeType: input.addressMimeType,
      addressStorageKey,
      addressSha256: input.addressSha256,
      ocrText: input.ocrText,
      confidence: input.confidence,
      sha256: input.sha256,
      extractedData: input.extractedData,
    });

    if (hasDatabase()) {
      const ids = [input.identityUploadId, input.addressUploadId].filter(Boolean) as string[];
      await db().pendingUpload.updateMany({ where: { id: { in: ids }, userId: user.id }, data: { consumedAt: new Date() } });
    }

    return NextResponse.json(application, { status: 202 });
  } catch (error) {
    return errorResponse(error);
  }
}
