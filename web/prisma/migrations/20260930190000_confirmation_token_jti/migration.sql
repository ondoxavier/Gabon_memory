-- Empêche le rejeu d'un confirmationToken : chaque jti est enregistré dès sa
-- première consommation, y compris si une nouvelle clé d'idempotence est
-- fournie pour l'opération elle-même.
CREATE TABLE "ConsumedConfirmationToken" (
    "jti" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "consumedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConsumedConfirmationToken_pkey" PRIMARY KEY ("jti")
);

CREATE INDEX "ConsumedConfirmationToken_expiresAt_idx" ON "ConsumedConfirmationToken"("expiresAt");
