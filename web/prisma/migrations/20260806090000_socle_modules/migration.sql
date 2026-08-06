CREATE TYPE "UserRole" AS ENUM ('CUSTOMER', 'AGENT', 'ADMIN');
CREATE TYPE "TransactionDirection" AS ENUM ('DEBIT', 'CREDIT');

ALTER TYPE "TransactionType" ADD VALUE IF NOT EXISTS 'MERCHANT_PAYMENT';
ALTER TYPE "TransactionType" ADD VALUE IF NOT EXISTS 'DEPOSIT';
ALTER TYPE "TransactionType" ADD VALUE IF NOT EXISTS 'WITHDRAWAL';

ALTER TABLE "User" ADD COLUMN "role" "UserRole" NOT NULL DEFAULT 'CUSTOMER';
ALTER TABLE "User" ADD COLUMN "preferredChannel" TEXT NOT NULL DEFAULT 'voice';

ALTER TABLE "WebAuthnCredential" ADD COLUMN "label" TEXT;
ALTER TABLE "WebAuthnCredential" ADD COLUMN "revokedAt" TIMESTAMP(3);

ALTER TABLE "KycApplication" ADD COLUMN "reviewNote" TEXT;
ALTER TABLE "KycApplication" ADD COLUMN "reviewedAt" TIMESTAMP(3);

ALTER TABLE "Ticket" ADD COLUMN "channel" TEXT NOT NULL DEFAULT 'app';
ALTER TABLE "Ticket" ADD COLUMN "assignedTeam" TEXT NOT NULL DEFAULT 'Service client Moov Money';

ALTER TABLE "Transaction" ADD COLUMN "direction" "TransactionDirection" NOT NULL DEFAULT 'DEBIT';
ALTER TABLE "Transaction" ADD COLUMN "label" TEXT;
ALTER TABLE "Transaction" ADD COLUMN "category" TEXT;

ALTER TABLE "Notification" ADD COLUMN "link" TEXT;
ALTER TABLE "Notification" ADD COLUMN "severity" TEXT NOT NULL DEFAULT 'info';

CREATE TABLE "SandboxAccount" ("id" TEXT NOT NULL, "userId" TEXT NOT NULL, "balance" DECIMAL(18,2) NOT NULL, "currency" TEXT NOT NULL DEFAULT 'XAF', "pinStatus" TEXT NOT NULL DEFAULT 'ok', "pinAttemptsLeft" INTEGER NOT NULL DEFAULT 3, "simStatus" TEXT NOT NULL DEFAULT 'active', "pukLocked" BOOLEAN NOT NULL DEFAULT false, "segment" TEXT NOT NULL DEFAULT 'standard', "avgMonthlySpend" DECIMAL(18,2) NOT NULL DEFAULT 0, "txPerWeek" DOUBLE PRECISION NOT NULL DEFAULT 0, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "SandboxAccount_pkey" PRIMARY KEY ("id"));
CREATE TABLE "OfferCatalog" ("id" TEXT NOT NULL, "title" TEXT NOT NULL, "description" TEXT NOT NULL, "price" TEXT NOT NULL, "priceAmount" DECIMAL(18,2), "color" TEXT NOT NULL DEFAULT 'orange', "category" TEXT NOT NULL DEFAULT 'forfait', "segments" TEXT[], "active" BOOLEAN NOT NULL DEFAULT true, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "OfferCatalog_pkey" PRIMARY KEY ("id"));
CREATE TABLE "OfferSubscription" ("id" TEXT NOT NULL, "offerId" TEXT NOT NULL, "userId" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'active', "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "OfferSubscription_pkey" PRIMARY KEY ("id"));
CREATE TABLE "TicketEvent" ("id" TEXT NOT NULL, "status" "TicketStatus" NOT NULL, "note" TEXT, "author" TEXT NOT NULL DEFAULT 'system', "ticketId" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "TicketEvent_pkey" PRIMARY KEY ("id"));
CREATE TABLE "KycEvent" ("id" TEXT NOT NULL, "status" "KycStatus" NOT NULL, "note" TEXT, "applicationId" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "KycEvent_pkey" PRIMARY KEY ("id"));

CREATE UNIQUE INDEX "SandboxAccount_userId_key" ON "SandboxAccount"("userId");
CREATE INDEX "OfferSubscription_userId_createdAt_idx" ON "OfferSubscription"("userId", "createdAt");
CREATE INDEX "TicketEvent_ticketId_createdAt_idx" ON "TicketEvent"("ticketId", "createdAt");
CREATE INDEX "KycEvent_applicationId_createdAt_idx" ON "KycEvent"("applicationId", "createdAt");
CREATE INDEX "Ticket_status_createdAt_idx" ON "Ticket"("status", "createdAt");
CREATE INDEX "KycApplication_status_createdAt_idx" ON "KycApplication"("status", "createdAt");
CREATE INDEX "Transaction_userId_createdAt_idx" ON "Transaction"("userId", "createdAt");

ALTER TABLE "SandboxAccount" ADD CONSTRAINT "SandboxAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OfferSubscription" ADD CONSTRAINT "OfferSubscription_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "OfferCatalog"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OfferSubscription" ADD CONSTRAINT "OfferSubscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TicketEvent" ADD CONSTRAINT "TicketEvent_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "KycEvent" ADD CONSTRAINT "KycEvent_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "KycApplication"("id") ON DELETE CASCADE ON UPDATE CASCADE;
