import { describe, expect, it } from "vitest";
import { leadFromDraft, parseCart, reminderLink, reminderMessage } from "../../src/lib/leads";
import { trackingLink, trackingMessage, trackingPageUrl, TRACKING_RE } from "../../src/lib/admin/trackingMessage";

const TOKEN = "3f2b8c1e-4d5a-4b6c-9e7f-0a1b2c3d4e5f";

describe("commandes non terminées", () => {
  it("garde une fiche dès qu'un numéro algérien valide est tapé, normalisé", () => {
    const lead = leadFromDraft({ token: TOKEN, fullName: " Amina  Benali ", phone: "+213 771 23 45 67", wilaya: "16", commune: "Alger Centre", locale: "fr", cart: "kit-portrait-50:1,support:1" });
    expect(lead).toEqual({ token: TOKEN, fullName: "Amina  Benali", phone: "0771234567", gift: false, wilaya: "16", commune: "Alger Centre", locale: "fr", cart: "kit-portrait-50:1,support:1" });
  });

  it("rien sans numéro valide ni jeton correct", () => {
    expect(leadFromDraft({ token: TOKEN, phone: "0771 23" })).toBeNull();
    expect(leadFromDraft({ token: TOKEN, phone: "" })).toBeNull();
    expect(leadFromDraft({ token: "court", phone: "0771234567" })).toBeNull();
    expect(leadFromDraft({ token: "<script>alert(1)</script>xxxxxxxx", phone: "0771234567" })).toBeNull();
  });

  it("cadeau : on garde l'acheteur (numéro étranger accepté), pas le destinataire", () => {
    const lead = leadFromDraft({ token: TOKEN, gift: true, fullName: "Mère", phone: "0661000000", buyerName: "Yacine", buyerPhone: "+33 6 12 34 56 78" });
    expect(lead?.phone).toBe("+33612345678");
    expect(lead?.fullName).toBe("Yacine");
    expect(lead?.gift).toBe(true);
    expect(leadFromDraft({ token: TOKEN, gift: true, phone: "0661000000", buyerPhone: "" })).toBeNull();
  });

  it("valeurs inconnues écartées : wilaya, langue, panier mal formé", () => {
    const lead = leadFromDraft({ token: TOKEN, phone: "0551234567", wilaya: "99", locale: "de", cart: "kit:1;drop table" });
    expect(lead).toMatchObject({ wilaya: "", locale: "fr", cart: "" });
  });

  it("panier lu en lignes", () => {
    expect(parseCart("kit-portrait-50:2,bougie:1")).toEqual([
      { slug: "kit-portrait-50", quantity: 2 },
      { slug: "bougie", quantity: 1 },
    ]);
    expect(parseCart("")).toEqual([]);
  });

  it("message de relance dans la langue du client, avec le prénom", () => {
    expect(reminderMessage({ fullName: "Amina Benali", locale: "fr" })).toMatch(/^Bonjour Amina,/);
    expect(reminderMessage({ fullName: "", locale: "fr" })).toMatch(/^Bonjour,/);
    expect(reminderMessage({ fullName: "Amina", locale: "ar" })).toContain("السلام عليكم Amina");
    expect(reminderMessage({ fullName: "Sam", locale: "en" })).toMatch(/^Hello Sam,/);
    const link = reminderLink({ fullName: "Amina", locale: "fr", phone: "0771234567" });
    expect(link).toMatch(/^https:\/\/wa\.me\/213771234567\?text=Bonjour%20Amina/);
    expect(reminderLink({ fullName: "A", locale: "fr", phone: "123" })).toBeNull();
  });
});

describe("message WhatsApp de suivi du colis", () => {
  const base = { number: "DK-ABC123", locale: "fr", fullName: "Amina Benali", phone: "0771234567", carrierName: "Yalidine", trackingNumber: "YAL-12345", trackingUrl: "https://suivi.exemple.dz/colis/{code}", cashOnDelivery: true };

  it("lien de suivi : {code} remplacé, adresse sans {code} gardée telle quelle, rien sans https", () => {
    expect(trackingPageUrl("https://x.dz/t/{code}", "A 1")).toBe("https://x.dz/t/A%201");
    expect(trackingPageUrl("https://x.dz/suivi", null)).toBe("https://x.dz/suivi");
    expect(trackingPageUrl("https://x.dz/t/{code}", null)).toBeNull();
    expect(trackingPageUrl("http://x.dz/t/{code}", "A1")).toBeNull();
    expect(trackingPageUrl("javascript:alert(1)", "A1")).toBeNull();
  });

  it("numéro de colis, société, lien et paiement à la réception", () => {
    const m = trackingMessage(base);
    expect(m).toMatch(/^Bonjour Amina,/);
    expect(m).toContain("DK-ABC123");
    expect(m).toContain("avec Yalidine");
    expect(m).toContain("Numéro de colis : YAL-12345");
    expect(m).toContain("Suivre le colis : https://suivi.exemple.dz/colis/YAL-12345");
    expect(m).toContain("Vous payez à la réception.");
  });

  it("sans numéro de colis ni adresse : message court, sans ligne vide", () => {
    const m = trackingMessage({ ...base, trackingNumber: null, trackingUrl: null });
    expect(m).not.toContain("colis :");
    expect(m).not.toContain("Suivre");
    expect(m.split("\n")).toHaveLength(3);
  });

  it("arabe et cadeau : le livreur appelle le destinataire, pas de « vous payez »", () => {
    const ar = trackingMessage({ ...base, locale: "ar" });
    expect(ar).toContain("رقم الطرد: YAL-12345");
    const gift = trackingMessage({ ...base, giftRecipient: "Fatima Benali" });
    expect(gift).toContain("Le livreur appellera Fatima");
    expect(gift).not.toContain("Vous payez");
  });

  it("lien wa.me vers le client ; numéro de colis contrôlé", () => {
    expect(trackingLink(base)).toMatch(/^https:\/\/wa\.me\/213771234567\?text=/);
    expect(trackingLink({ ...base, phone: "abc" })).toBeNull();
    expect(TRACKING_RE.test("YAL-12345")).toBe(true);
    expect(TRACKING_RE.test("<b>")).toBe(false);
  });
});
