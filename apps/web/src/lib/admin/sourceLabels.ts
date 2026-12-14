/** Origine d'une commande, en clair (liste, fiche, statistiques). */
export const MANUAL_SOURCES = { whatsapp: "WhatsApp", instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok", telephone: "Téléphone", boutique: "En direct", autre: "Autre" } as const;
export const SOURCE_FR: Record<string, string> = { site: "Site", ...MANUAL_SOURCES };
