-- Commandes non terminées : téléphone gardé pour relancer le client sur WhatsApp.
CREATE TYPE "LeadStatus" AS ENUM ('NEW', 'CONTACTED', 'ORDERED', 'DISMISSED');

CREATE TABLE "CheckoutLead" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "fullName" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL,
    "wilaya" TEXT NOT NULL DEFAULT '',
    "commune" TEXT NOT NULL DEFAULT '',
    "locale" TEXT NOT NULL DEFAULT 'fr',
    "gift" BOOLEAN NOT NULL DEFAULT false,
    "cart" TEXT NOT NULL DEFAULT '',
    "fingerprint" TEXT NOT NULL,
    "status" "LeadStatus" NOT NULL DEFAULT 'NEW',
    "orderNumber" TEXT,
    "contactedBy" TEXT,
    "contactedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CheckoutLead_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CheckoutLead_token_key" ON "CheckoutLead"("token");
CREATE INDEX "CheckoutLead_status_updatedAt_idx" ON "CheckoutLead"("status", "updatedAt");
CREATE INDEX "CheckoutLead_phone_idx" ON "CheckoutLead"("phone");
CREATE INDEX "CheckoutLead_fingerprint_createdAt_idx" ON "CheckoutLead"("fingerprint", "createdAt");
