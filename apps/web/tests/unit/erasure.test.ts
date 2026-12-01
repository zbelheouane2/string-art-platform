import { describe, expect, it } from "vitest";
import { anonymizedAddress, ERASED_NAME, isErasedAddress, orderPhones } from "../../src/lib/admin/erasure";

const NOW = new Date("2026-12-01T15:00:00Z");

describe("effacement des données d'un client", () => {
  it("adresse : plus rien qui identifie la personne, la wilaya reste pour les statistiques", () => {
    const before = { recipient: { fullName: "Amina Benali", phone: "0771234567" }, wilaya: "16", commune: "Bab Ezzouar", note: "Sonner 2 fois", gift: null };
    const after = anonymizedAddress(before, NOW);
    expect(after).toEqual({ recipient: { fullName: ERASED_NAME, phone: "" }, wilaya: "16", commune: "", note: "", gift: null, erasedAt: NOW.toISOString() });
    const text = JSON.stringify(after);
    for (const secret of ["Amina", "0771234567", "Bab Ezzouar", "Sonner"]) expect(text).not.toContain(secret);
    expect(isErasedAddress(after)).toBe(true);
    expect(isErasedAddress(before)).toBe(false);
  });

  it("cadeau : e-mail de l'acheteur et message effacés, la mention cadeau reste", () => {
    const after = anonymizedAddress({ recipient: { fullName: "Mère", phone: "0661000000" }, wilaya: "31", gift: { buyerEmail: "fils@exemple.fr", message: "Joyeux anniversaire maman" } }, NOW);
    expect(after.gift).toEqual({ buyerEmail: null, message: "" });
    expect(JSON.stringify(after)).not.toMatch(/fils@|maman|0661/);
  });

  it("adresse vide ou mal formée : pas d'erreur", () => {
    expect(anonymizedAddress(null, NOW)).toMatchObject({ wilaya: "", recipient: { fullName: ERASED_NAME } });
    expect(isErasedAddress(null)).toBe(false);
  });

  it("téléphones de la commande : client et destinataire, sans doublon ni vide", () => {
    expect(orderPhones({ customerPhone: "0771234567", shippingAddress: { recipient: { phone: "0771234567" } } })).toEqual(["0771234567"]);
    expect(orderPhones({ customerPhone: "+33612345678", shippingAddress: { recipient: { phone: "0661000000" } } })).toEqual(["+33612345678", "0661000000"]);
    expect(orderPhones({ customerPhone: null, shippingAddress: { recipient: { phone: "" } } })).toEqual([]);
  });
});
