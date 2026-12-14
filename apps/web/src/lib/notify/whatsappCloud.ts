import { createHmac, timingSafeEqual } from "node:crypto";
import type { WhatsappSettings } from "@/lib/settingsSchemas";

/**
 * WhatsApp Business, API Cloud de Meta (fonctions pures, testées).
 * Envoi : POST https://graph.facebook.com/{version}/{phone_number_id}/messages
 * avec un modèle de message approuvé. Réception : webhook signé
 * (en-tête X-Hub-Signature-256 = HMAC-SHA256 du corps brut avec le secret de l'application).
 */
export const GRAPH_BASE = "https://graph.facebook.com";

export type WaKind = "confirmation" | "tracking";

/** Le compte est-il utilisable pour ce type de message ? */
export function whatsappReady(s: WhatsappSettings, kind?: WaKind): boolean {
  if (!s.enabled || !s.accessToken || !s.phoneNumberId) return false;
  return kind ? !!s.templates[kind] : true;
}

/** Code de langue Meta du modèle pour la langue du client (repli : français). */
export function templateLanguage(s: WhatsappSettings, locale: string): string {
  const k = (locale === "ar" || locale === "en" ? locale : "fr") as "fr" | "en" | "ar";
  return s.languages[k] || s.languages.fr || "fr";
}

/** Valeurs des variables d'un modèle : texte court, sans retour à la ligne (règle de Meta). */
const clean = (v: string) => v.replace(/[\n\t]+/g, " ").replace(/ {4,}/g, "   ").trim().slice(0, 200) || "-";

/**
 * Corps d'envoi d'un modèle. Confirmation : {{1}} prénom, {{2}} n° de commande,
 * {{3}} total ; deux boutons de réponse rapide (Oui / Annuler) qui renvoient
 * « CONFIRM:<n°> » ou « CANCEL:<n°> ». Suivi : {{1}} prénom, {{2}} n° de commande,
 * {{3}} société, {{4}} n° de colis.
 */
export function templateMessage(input: { to: string; template: string; language: string; kind: WaKind; params: string[]; orderNumber: string }) {
  const components: object[] = [{ type: "body", parameters: input.params.map((text) => ({ type: "text", text: clean(text) })) }];
  if (input.kind === "confirmation") {
    components.push(
      { type: "button", sub_type: "quick_reply", index: "0", parameters: [{ type: "payload", payload: `CONFIRM:${input.orderNumber}` }] },
      { type: "button", sub_type: "quick_reply", index: "1", parameters: [{ type: "payload", payload: `CANCEL:${input.orderNumber}` }] },
    );
  }
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: input.to,
    type: "template",
    template: { name: input.template, language: { code: input.language }, components },
  };
}

/** Vérifie la signature du webhook (comparaison en temps constant). */
export function verifySignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header || !appSecret || !header.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  const got = header.slice(7);
  if (!/^[0-9a-f]{64}$/.test(got)) return false;
  return timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(got, "hex"));
}

export type WaEvent =
  | { type: "status"; wamid: string; status: "sent" | "delivered" | "read" | "failed" }
  | { type: "reply"; contextWamid: string | null; action: "confirm" | "cancel" | "text"; orderNumber: string | null; text: string };

// Fin de mot : espace, ponctuation ou fin du texte (\b ne connaît pas l'arabe).
const END = "(?=$|[\\s.,!?؟،:;)])";
const YES = new RegExp(`^(oui|yes|ok|d'accord|daccord|confirm(e|é|er)?|نعم|ايه|إيه|واه|اكيد|أكيد|وي)${END}`, "i");
const NO = new RegExp(`^(non|no|annul(er|e|é)?|cancel|لا|الغاء|إلغاء)${END}`, "i");

/** Lit les notifications du webhook : états de remise et réponses des clients. */
export function parseWebhook(body: unknown): WaEvent[] {
  const out: WaEvent[] = [];
  const entries = (body as { entry?: unknown[] })?.entry;
  if (!Array.isArray(entries)) return out;
  for (const e of entries) {
    for (const ch of ((e as { changes?: unknown[] }).changes ?? []) as { value?: Record<string, unknown> }[]) {
      const v = ch.value ?? {};
      for (const st of (v.statuses ?? []) as { id?: string; status?: string }[]) {
        if (st.id && (st.status === "sent" || st.status === "delivered" || st.status === "read" || st.status === "failed")) out.push({ type: "status", wamid: st.id, status: st.status });
      }
      for (const m of (v.messages ?? []) as { type?: string; context?: { id?: string }; button?: { payload?: string; text?: string }; interactive?: { button_reply?: { id?: string; title?: string } }; text?: { body?: string } }[]) {
        const contextWamid = m.context?.id ?? null;
        const payload = m.button?.payload ?? m.interactive?.button_reply?.id ?? "";
        const pm = /^(CONFIRM|CANCEL):(DK-[0-9A-Z]{6})$/.exec(payload);
        if (pm) {
          out.push({ type: "reply", contextWamid, action: pm[1] === "CONFIRM" ? "confirm" : "cancel", orderNumber: pm[2], text: m.button?.text ?? "" });
          continue;
        }
        const text = (m.text?.body ?? m.button?.text ?? m.interactive?.button_reply?.title ?? "").trim().slice(0, 500);
        if (!text) continue;
        const action = YES.test(text) ? "confirm" : NO.test(text) ? "cancel" : "text";
        out.push({ type: "reply", contextWamid, action, orderNumber: null, text });
      }
    }
  }
  return out;
}

/** Ordre des états : on ne revient jamais en arrière (Meta peut envoyer « delivered » après « read »). */
const RANK = { sent: 1, delivered: 2, read: 3, failed: 4 } as const;
export function laterStatus(current: string, next: keyof typeof RANK): boolean {
  return (RANK[next] ?? 0) > (RANK[current as keyof typeof RANK] ?? 0);
}
