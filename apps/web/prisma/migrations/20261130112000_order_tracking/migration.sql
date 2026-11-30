-- Suivi des colis : numéro de colis par commande, page de suivi par société de livraison.
ALTER TABLE "Order" ADD COLUMN "trackingNumber" TEXT;
ALTER TABLE "Carrier" ADD COLUMN "trackingUrl" TEXT;
