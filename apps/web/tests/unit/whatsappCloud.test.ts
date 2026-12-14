import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { laterStatus, parseWebhook, templateLanguage, templateMessage, verifySignature, whatsappReady } from "@/lib/notify/whatsappCloud";
import { whatsappSchema, type WhatsappSettings } from "@/lib/settingsSchemas";

const s: WhatsappSettings = {
  enabled: true,
  accessToken: "EAAG" + "x".repeat(40),
  phoneNumberId: "1234567890",
  appSecret: "0123456789abcdef0123456789abcdef",
  verifyToken: "verif",
  apiVersion: "v23.0",
  templates: { confirmation: "confirmation_commande", tracking: "" },
  languages: { fr: "fr", en: "en_US", ar: "ar" },
  autoConfirmation: true,
  autoTracking: false,
  lastTestOk: null,
};

const hook = (value: object) => ({ object: "whatsapp_business_account", entry: [{ id: "1", changes: [{ field: "messages", value }] }] });

describe("WhatsApp Business : réglages", () => {
  it("prêt seulement avec jeton, numéro et modèle", () => {
    expect(whatsappReady(s, "confirmation")).toBe(true);
    expect(whatsappReady(s, "tracking")).toBe(false);
    expect(whatsappReady({ ...s, enabled: false }, "confirmation")).toBe(false);
    expect(whatsappReady({ ...s, accessToken: "" })).toBe(false);
  });
  it("langue du modèle selon la langue du client", () => {
    expect(templateLanguage(s, "en")).toBe("en_US");
    expect(templateLanguage(s, "ar")).toBe("ar");
    expect(templateLanguage(s, "de")).toBe("fr");
  });
  it("schéma : identifiant du numéro en chiffres, noms de modèles en minuscules", () => {
    expect(whatsappSchema.safeParse(s).success).toBe(true);
    expect(whatsappSchema.safeParse({ ...s, phoneNumberId: "+213 5" }).success).toBe(false);
    expect(whatsappSchema.safeParse({ ...s, templates: { confirmation: "Confirmation", tracking: "" } }).success).toBe(false);
  });
});

describe("WhatsApp Business : envoi", () => {
  it("modèle de confirmation avec variables et boutons qui portent le n° de commande", () => {
    const m = templateMessage({ to: "213551234567", template: "confirmation_commande", language: "fr", kind: "confirmation", params: ["Amina", "DK-ABC123", "5 900 DA"], orderNumber: "DK-ABC123" });
    expect(m).toMatchObject({ messaging_product: "whatsapp", to: "213551234567", type: "template", template: { name: "confirmation_commande", language: { code: "fr" } } });
    const [body, yes, no] = m.template.components as { type: string; parameters: { text?: string; payload?: string }[] }[];
    expect(body.parameters.map((p) => p.text)).toEqual(["Amina", "DK-ABC123", "5 900 DA"]);
    expect(yes.parameters[0].payload).toBe("CONFIRM:DK-ABC123");
    expect(no.parameters[0].payload).toBe("CANCEL:DK-ABC123");
  });
  it("suivi : pas de boutons, variables sans retour à la ligne ni vides", () => {
    const m = templateMessage({ to: "213551234567", template: "suivi", language: "ar", kind: "tracking", params: ["A\nB", "DK-ABC123", "", "YAL-1"], orderNumber: "DK-ABC123" });
    expect(m.template.components).toHaveLength(1);
    expect((m.template.components[0] as { parameters: { text: string }[] }).parameters.map((p) => p.text)).toEqual(["A B", "DK-ABC123", "-", "YAL-1"]);
  });
});

describe("WhatsApp Business : webhook", () => {
  it("signature HMAC du corps brut", () => {
    const raw = JSON.stringify(hook({ statuses: [] }));
    const sig = "sha256=" + createHmac("sha256", s.appSecret).update(raw).digest("hex");
    expect(verifySignature(raw, sig, s.appSecret)).toBe(true);
    expect(verifySignature(raw + " ", sig, s.appSecret)).toBe(false);
    expect(verifySignature(raw, sig, "autre")).toBe(false);
    expect(verifySignature(raw, null, s.appSecret)).toBe(false);
    expect(verifySignature(raw, "sha256=zz", s.appSecret)).toBe(false);
  });
  it("lit les états de remise", () => {
    expect(parseWebhook(hook({ statuses: [{ id: "wamid.1", status: "read" }, { id: "wamid.2", status: "bizarre" }] }))).toEqual([{ type: "status", wamid: "wamid.1", status: "read" }]);
  });
  it("lit les boutons de réponse rapide", () => {
    const ev = parseWebhook(hook({ messages: [{ from: "213551234567", type: "button", context: { id: "wamid.1" }, button: { payload: "CONFIRM:DK-ABC123", text: "Oui, je confirme" } }] }));
    expect(ev).toEqual([{ type: "reply", contextWamid: "wamid.1", action: "confirm", orderNumber: "DK-ABC123", text: "Oui, je confirme" }]);
    expect(parseWebhook(hook({ messages: [{ type: "button", button: { payload: "CANCEL:DK-ABC123" } }] }))[0]).toMatchObject({ action: "cancel", orderNumber: "DK-ABC123" });
  });
  it("comprend « oui » et « نعم » écrits à la main, garde le reste en texte libre", () => {
    const one = (body: string) => parseWebhook(hook({ messages: [{ type: "text", context: { id: "wamid.9" }, text: { body } }] }))[0];
    expect(one("Oui merci")).toMatchObject({ action: "confirm", orderNumber: null, contextWamid: "wamid.9" });
    expect(one("نعم")).toMatchObject({ action: "confirm" });
    expect(one("Non")).toMatchObject({ action: "cancel" });
    expect(one("Je peux changer l'adresse ?")).toMatchObject({ action: "text", text: "Je peux changer l'adresse ?" });
  });
  it("ignore les corps inattendus et les faux numéros de commande", () => {
    expect(parseWebhook(null)).toEqual([]);
    expect(parseWebhook({ entry: "x" })).toEqual([]);
    expect(parseWebhook(hook({ messages: [{ type: "button", button: { payload: "CONFIRM:DK-1; DROP" } }] }))).toEqual([]);
    expect(parseWebhook(hook({ messages: [{ type: "button", button: { payload: "CONFIRM:DK-1; DROP", text: "Oui" } }] }))[0]).toMatchObject({ action: "confirm", orderNumber: null });
  });
  it("l'état d'un message ne recule pas", () => {
    expect(laterStatus("sent", "delivered")).toBe(true);
    expect(laterStatus("read", "delivered")).toBe(false);
    expect(laterStatus("delivered", "failed")).toBe(true);
  });
});
