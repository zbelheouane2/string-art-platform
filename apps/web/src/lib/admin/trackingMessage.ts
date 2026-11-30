import { brand } from "@/config/brand";
import { whatsappUrl } from "@/lib/contact";
import { waNumber } from "./orderConfirmation";

/**
 * Message de suivi envoyé à la main par WhatsApp (lien wa.me, gratuit) quand
 * le colis est parti : numéro de commande, numéro de colis et lien de suivi
 * de la société de livraison, dans la langue du client.
 */
export interface TrackingInput {
  number: string;
  locale: string;
  fullName: string;
  phone: string;
  carrierName?: string | null;
  trackingNumber?: string | null;
  /** Page de suivi de la société ; « {code} » est remplacé par le numéro de colis. */
  trackingUrl?: string | null;
  /** Paiement à la livraison : on le rappelle. */
  cashOnDelivery?: boolean;
  /** Cadeau : on écrit à l'acheteur, le livreur appelle le destinataire. */
  giftRecipient?: string | null;
}

/** Numéro de colis accepté : lettres, chiffres, tirets (4 à 40 caractères). */
export const TRACKING_RE = /^[A-Za-z0-9-]{4,40}$/;

/** Adresse de suivi de la société acceptée : https, sans espace ni guillemet. */
export const TRACKING_URL_RE = /^https:\/\/[^\s"'<>]{4,300}$/;

/** Lien de suivi du colis, ou null s'il manque l'adresse ou le numéro. */
export function trackingPageUrl(template: string | null | undefined, code: string | null | undefined): string | null {
  if (!template || !TRACKING_URL_RE.test(template)) return null;
  if (!template.includes("{code}")) return template;
  return code ? template.replaceAll("{code}", encodeURIComponent(code)) : null;
}

const firstName = (full: string) => full.trim().split(/\s+/)[0] ?? "";

export function trackingMessage(o: TrackingInput): string {
  const lang = o.locale === "ar" ? "ar" : o.locale === "en" ? "en" : "fr";
  const name = firstName(o.fullName);
  const url = trackingPageUrl(o.trackingUrl, o.trackingNumber);
  const carrier = o.carrierName ?? "";
  const gift = o.giftRecipient ? firstName(o.giftRecipient) : "";
  if (lang === "ar") {
    return [
      `السلام عليكم ${name}،`,
      `طلبك من ${brand.name} (رقم ${o.number}) في الطريق إليك${carrier ? ` مع ${carrier}` : ""}.`,
      ...(o.trackingNumber ? [`رقم الطرد: ${o.trackingNumber}`] : []),
      ...(url ? [`تتبع الطرد: ${url}`] : []),
      gift ? `سيتصل عامل التوصيل بـ ${gift} قبل الوصول.` : `سيتصل بك عامل التوصيل قبل الوصول.${o.cashOnDelivery ? " الدفع عند الاستلام." : ""}`,
    ].join("\n");
  }
  if (lang === "en") {
    return [
      `Hello ${name},`,
      `Your ${brand.name} order (${o.number}) is on its way${carrier ? ` with ${carrier}` : ""}.`,
      ...(o.trackingNumber ? [`Parcel number: ${o.trackingNumber}`] : []),
      ...(url ? [`Track your parcel: ${url}`] : []),
      gift ? `The courier will call ${gift} before delivery.` : `The courier will call you before delivery.${o.cashOnDelivery ? " You pay on delivery." : ""}`,
    ].join("\n");
  }
  return [
    `Bonjour ${name},`,
    `Votre commande ${brand.name} (n° ${o.number}) est en route${carrier ? ` avec ${carrier}` : ""}.`,
    ...(o.trackingNumber ? [`Numéro de colis : ${o.trackingNumber}`] : []),
    ...(url ? [`Suivre le colis : ${url}`] : []),
    gift ? `Le livreur appellera ${gift} avant de passer.` : `Le livreur vous appellera avant de passer.${o.cashOnDelivery ? " Vous payez à la réception." : ""}`,
  ].join("\n");
}

/** Lien wa.me prêt à ouvrir, ou null si le numéro est inutilisable. */
export function trackingLink(o: TrackingInput): string | null {
  const number = waNumber(o.phone);
  return number ? whatsappUrl(number, trackingMessage(o)) : null;
}
