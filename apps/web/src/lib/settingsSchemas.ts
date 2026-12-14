import { z } from "zod";

/** Schémas des réglages de l'admin (sans accès à la base : testables). */
const texts = z.object({ fr: z.string().max(300), en: z.string().max(300), ar: z.string().max(300) });

export const announcementSchema = z.object({
  /** Message permanent (vide dans une langue : le texte d'origine du site est gardé). */
  base: texts,
  /** Messages programmés (offres d'occasion : Aïd, Fête des mères…), prioritaires pendant leurs dates. */
  scheduled: z
    .array(
      z.object({
        id: z.string(),
        label: z.string().max(60),
        texts,
        startsAt: z.string().nullable(),
        endsAt: z.string().nullable(),
        active: z.boolean(),
      }),
    )
    .max(30),
  /** Masquer complètement la bande d'annonce. */
  hidden: z.boolean(),
});
export type Announcement = z.infer<typeof announcementSchema>;

export const contactsSchema = z.object({
  whatsapp: z.string().max(20),
  supportEmail: z.string().max(120),
  instagram: z.string().max(300),
  facebook: z.string().max(300),
  tiktok: z.string().max(300),
  anpdp: z.string().max(80),
});
export type Contacts = z.infer<typeof contactsSchema>;

export const googleSheetSchema = z.object({
  url: z.string().max(400),
  secret: z.string().max(120),
  enabled: z.boolean(),
  /** Mettre aussi à jour la colonne « Statut » quand l'état d'une commande change. */
  syncStatus: z.boolean(),
  lastTestAt: z.string().nullable(),
  lastTestOk: z.boolean().nullable(),
});
export type GoogleSheetSettings = z.infer<typeof googleSheetSchema>;

/** Photos du site remplacées dans l'admin : emplacement → adresse de l'image. */
export const imagesSchema = z.record(z.string(), z.string().max(300));

/** Référencement par page : chemin (« », « /kit »…) → langue → titre et description pour Google. */
export const seoSchema = z.record(z.string(), z.record(z.string(), z.object({ title: z.string().max(70), description: z.string().max(170) })));
export type SeoOverrides = z.infer<typeof seoSchema>;

/** Questions ajoutées à la FAQ (après celles d'origine) et questions d'origine masquées. */
export const faqSchema = z.object({
  hidden: z.array(z.string()).max(20),
  extra: z.array(z.object({ id: z.string(), q: texts, a: z.object({ fr: z.string().max(1500), en: z.string().max(1500), ar: z.string().max(1500) }) })).max(30),
});
export type FaqSettings = z.infer<typeof faqSchema>;

/** Message de la bande d'annonce à afficher maintenant, ou null (texte d'origine). */
export function pickAnnouncement(a: Announcement, locale: string, now = new Date()): { text: string | null; hidden: boolean } {
  if (a.hidden) return { text: null, hidden: true };
  const key = (["fr", "en", "ar"].includes(locale) ? locale : "fr") as "fr" | "en" | "ar";
  const live = a.scheduled.find((s) => s.active && (!s.startsAt || new Date(s.startsAt) <= now) && (!s.endsAt || new Date(s.endsAt) >= now) && s.texts[key].trim());
  if (live) return { text: live.texts[key].trim(), hidden: false };
  return { text: a.base[key].trim() || null, hidden: false };
}


/**
 * Notifications de l'admin : Telegram (bot du propriétaire) et notifications du
 * téléphone (Web Push, clés VAPID créées au premier passage sur la page).
 * Les messages ne contiennent jamais le nom ni le téléphone du client.
 */
export const notificationsSchema = z.object({
  telegramEnabled: z.boolean(),
  telegramToken: z.string().max(100),
  telegramChatId: z.string().max(40),
  pushPublicKey: z.string().max(200),
  pushPrivateKey: z.string().max(100),
  /** Événements notifiés (nouvelle commande, alertes automatiques). */
  events: z.object({ newOrder: z.boolean(), alerts: z.boolean() }),
  lastTelegramTestOk: z.boolean().nullable(),
});
export type NotificationSettings = z.infer<typeof notificationsSchema>;

/** Coût d'achat ou de fabrication par article (slug → unité mineure), pour la marge des statistiques. */
export const costsSchema = z.record(z.string().max(40), z.number().int().min(0).max(100_000_000));
export type Costs = z.infer<typeof costsSchema>;

/** Alertes déjà envoyées (clé → date) : évite de renvoyer la même toutes les 30 minutes. */
export const alertStateSchema = z.object({ sent: z.record(z.string().max(120), z.string()) });
export type AlertState = z.infer<typeof alertStateSchema>;

/** Double vérification du propriétaire (TOTP) : secret, activation et codes de secours (empreintes). */
export const ownerTotpSchema = z.object({
  secret: z.string().max(64),
  enabled: z.boolean(),
  recovery: z.array(z.string().length(64)).max(10),
  enabledAt: z.string().nullable(),
});
export type OwnerTotp = z.infer<typeof ownerTotpSchema>;

/**
 * Comptes API des sociétés de livraison (code de la société → identifiants).
 * Saisis dans l'admin quand le compte marchand existe ; jamais réaffichés en clair.
 * Yalidine : apiId = « API ID », apiToken = « API Token ».
 * ZR Express : apiId = identifiant du compte (« Tenant »), apiToken = clé API.
 */
export const carrierApiSchema = z.record(
  z.string().max(40),
  z.object({
    enabled: z.boolean(),
    apiId: z.string().max(200),
    apiToken: z.string().max(400),
    /** Wilaya de départ des colis (code « 16 »…). */
    fromWilaya: z.string().regex(/^\d{2}$/).or(z.literal("")),
    lastTestAt: z.string().nullable(),
    lastTestOk: z.boolean().nullable(),
    lastSyncAt: z.string().nullable(),
  }),
);
export type CarrierApiSettings = z.infer<typeof carrierApiSchema>;
export type CarrierApiAccount = CarrierApiSettings[string];

/**
 * WhatsApp Business (API Cloud de Meta) : envoi automatique des messages de
 * confirmation et de suivi avec des modèles approuvés, et réception des réponses.
 */
export const whatsappSchema = z.object({
  enabled: z.boolean(),
  accessToken: z.string().max(600),
  phoneNumberId: z.string().regex(/^\d{0,30}$/),
  appSecret: z.string().max(100),
  /** Jeton de vérification du webhook, créé par le site. */
  verifyToken: z.string().max(80),
  apiVersion: z.string().regex(/^v\d{1,2}\.\d$/),
  templates: z.object({
    confirmation: z.string().regex(/^[a-z0-9_]{0,512}$/),
    tracking: z.string().regex(/^[a-z0-9_]{0,512}$/),
  }),
  /** Code de langue du modèle chez Meta pour chaque langue du site (« fr », « en_US », « ar »…). */
  languages: z.object({ fr: z.string().max(10), en: z.string().max(10), ar: z.string().max(10) }),
  autoConfirmation: z.boolean(),
  autoTracking: z.boolean(),
  lastTestOk: z.boolean().nullable(),
});
export type WhatsappSettings = z.infer<typeof whatsappSchema>;

/** Assistant de l'admin (Claude) : clé API saisie dans l'admin, jamais réaffichée. */
export const assistantSchema = z.object({
  enabled: z.boolean(),
  apiKey: z.string().max(300),
  effort: z.enum(["low", "medium", "high"]),
});
export type AssistantSettings = z.infer<typeof assistantSchema>;
