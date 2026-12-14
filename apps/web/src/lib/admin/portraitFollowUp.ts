import { brand } from "@/config/brand";
import { site } from "@/config/site";
import { whatsappUrl } from "@/lib/contact";
import { waNumber } from "./orderConfirmation";

/**
 * Suivi des portraits (calcul pur) : où en est le client avec son code, et
 * message WhatsApp pour lui demander un avis au bon moment.
 */
export interface PortraitState {
  code: string;
  redeemedAt: Date | null;
  /** Portrait choisi par le client (null : pas encore). */
  chosen: { guideStep: number; lines: number | null; guideDoneAt: Date | null } | null;
}

export type PortraitStage = "unused" | "activated" | "chosen" | "weaving" | "finished";

export const STAGE_FR: Record<PortraitStage, string> = {
  unused: "Code pas encore utilisé",
  activated: "Code activé, portrait pas encore choisi",
  chosen: "Portrait choisi, tissage pas commencé",
  weaving: "Tissage en cours",
  finished: "Portrait terminé",
};

export function portraitStage(p: PortraitState): PortraitStage {
  if (!p.redeemedAt) return "unused";
  if (!p.chosen) return "activated";
  if (p.chosen.guideDoneAt) return "finished";
  return p.chosen.guideStep > 0 ? "weaving" : "chosen";
}

/** Avancement du tissage en % (null si inconnu). */
export function weavingPercent(p: PortraitState): number | null {
  if (!p.chosen?.lines) return null;
  if (p.chosen.guideDoneAt) return 100;
  return Math.min(99, Math.floor((p.chosen.guideStep / p.chosen.lines) * 100));
}

const firstName = (full: string) => full.trim().split(/\s+/)[0] ?? "";

export function reviewRequestMessage(o: { number: string; locale: string; fullName: string; finished: boolean }): string {
  const lang = o.locale === "ar" ? "ar" : o.locale === "en" ? "en" : "fr";
  const name = firstName(o.fullName);
  const url = `${site.url}/${lang}/suivi`;
  if (lang === "ar")
    return [
      `السلام عليكم ${name}،`,
      o.finished ? `مبروك على إنهاء لوحتك من ${brand.name}!` : `نتمنى أن يعجبك طقم ${brand.name} (طلب رقم ${o.number}).`,
      `هل يمكنك ترك رأيك في دقيقة؟ يساعدنا ذلك كثيرا: ${url}`,
      "ويسعدنا أن ترسل لنا صورة للوحة إن أردت.",
    ].join("\n");
  if (lang === "en")
    return [
      `Hello ${name},`,
      o.finished ? `Congratulations on finishing your ${brand.name} portrait!` : `We hope you are enjoying your ${brand.name} kit (order ${o.number}).`,
      `Could you leave a quick review? It helps us a lot: ${url}`,
      "We would also love to see a photo of your portrait if you like.",
    ].join("\n");
  return [
    `Bonjour ${name},`,
    o.finished ? `Bravo pour votre portrait ${brand.name} terminé !` : `Nous espérons que votre kit ${brand.name} vous plaît (commande n° ${o.number}).`,
    `Pourriez-vous laisser un avis en une minute ? Cela nous aide beaucoup : ${url}`,
    "Et si vous le souhaitez, envoyez-nous une photo de votre portrait.",
  ].join("\n");
}

export function reviewRequestLink(o: { number: string; locale: string; fullName: string; phone: string; finished: boolean }): string | null {
  const n = waNumber(o.phone);
  return n ? whatsappUrl(n, reviewRequestMessage(o)) : null;
}
