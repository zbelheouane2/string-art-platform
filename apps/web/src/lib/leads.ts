import { brand } from "@/config/brand";
import { WILAYAS } from "@/config/wilayas";
import { whatsappUrl } from "@/lib/contact";
import { waNumber } from "@/lib/admin/orderConfirmation";
import { normalizeDzPhone, normalizeIntlPhone } from "@/lib/orderSchema";

/**
 * Commandes non terminées : ce que le formulaire envoie pendant la saisie,
 * et le message WhatsApp de relance. Fonctions pures (testées sans base).
 */

/** Champs du formulaire de commande envoyés pendant la saisie. */
export interface LeadDraft {
  token?: string;
  fullName?: string;
  phone?: string;
  gift?: boolean;
  buyerName?: string;
  buyerPhone?: string;
  wilaya?: string;
  commune?: string;
  locale?: string;
  cart?: string;
}

export interface Lead {
  token: string;
  fullName: string;
  phone: string;
  gift: boolean;
  wilaya: string;
  commune: string;
  locale: "fr" | "en" | "ar";
  cart: string;
}

const TOKEN_RE = /^[A-Za-z0-9-]{16,64}$/;
const CART_RE = /^[a-z0-9-]{1,40}:\d{1,2}(,[a-z0-9-]{1,40}:\d{1,2}){0,9}$/;
const text = (v: unknown, max: number) =>
  String(v ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, max);

/**
 * Fiche à enregistrer, ou null si rien d'exploitable : il faut au moins un
 * numéro valide pour la personne à relancer (l'acheteur pour un cadeau).
 */
export function leadFromDraft(d: LeadDraft): Lead | null {
  const token = text(d.token, 64);
  if (!TOKEN_RE.test(token)) return null;
  const gift = d.gift === true;
  const rawPhone = gift ? d.buyerPhone : d.phone;
  const phone = gift
    ? normalizeIntlPhone(text(rawPhone, 30)) ?? normalizeDzPhone(text(rawPhone, 30))
    : normalizeDzPhone(text(rawPhone, 30));
  if (!phone) return null;
  const wilaya = text(d.wilaya, 3);
  const cart = text(d.cart, 400);
  const locale = d.locale === "ar" || d.locale === "en" ? d.locale : "fr";
  return {
    token,
    fullName: text(gift ? d.buyerName : d.fullName, 80),
    phone,
    gift,
    wilaya: WILAYAS.some((w) => w.code === wilaya) ? wilaya : "",
    commune: text(d.commune, 80),
    locale,
    cart: CART_RE.test(cart) ? cart : "",
  };
}

/** « kit-portrait-50:1,support:2 » → lignes du panier. */
export function parseCart(cart: string): { slug: string; quantity: number }[] {
  if (!CART_RE.test(cart)) return [];
  return cart.split(",").map((part) => {
    const [slug, q] = part.split(":");
    return { slug, quantity: Number(q) };
  });
}

const firstName = (full: string) => full.trim().split(/\s+/)[0] ?? "";

/** Message de relance, dans la langue du client, avec son prénom s'il l'a tapé. */
export function reminderMessage(lead: { fullName: string; locale: string }): string {
  const name = firstName(lead.fullName);
  if (lead.locale === "ar") {
    return [
      `السلام عليكم${name ? ` ${name}` : ""}،`,
      `هنا ${brand.name}. لاحظنا أنك بدأت طلب طقم البورتريه على موقعنا دون إكماله.`,
      `هل لديك سؤال؟ يمكننا إكمال الطلب معك هنا مباشرة.`,
    ].join("\n");
  }
  if (lead.locale === "en") {
    return [
      `Hello${name ? ` ${name}` : ""},`,
      `This is ${brand.name}. You started ordering the portrait kit on our website but didn't finish.`,
      `Do you have a question? We can complete the order with you right here.`,
    ].join("\n");
  }
  return [
    `Bonjour${name ? ` ${name}` : ""},`,
    `Ici ${brand.name}. Vous avez commencé une commande du kit portrait sur notre site sans la terminer.`,
    `Avez-vous une question ? Nous pouvons finaliser la commande avec vous ici, directement.`,
  ].join("\n");
}

/** Lien wa.me prêt à ouvrir, ou null si le numéro est inutilisable. */
export function reminderLink(lead: { fullName: string; locale: string; phone: string }): string | null {
  const number = waNumber(lead.phone);
  return number ? whatsappUrl(number, reminderMessage(lead)) : null;
}
