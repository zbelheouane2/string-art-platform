-- Badge promo du site : l'admin choisit quels codes sont annoncés publiquement.
ALTER TABLE "PromoCode" ADD COLUMN "showBadge" BOOLEAN NOT NULL DEFAULT false;
