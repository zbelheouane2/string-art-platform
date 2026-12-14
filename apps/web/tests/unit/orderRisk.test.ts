import { describe, expect, it } from "vitest";
import { assessRisk, nameProblem, phoneProblem, type PhoneHistory } from "@/lib/admin/risk";
import { orderTotals } from "@/lib/admin/orderEdit";

const clean: PhoneHistory = { delivered: 0, returned: 0, cancelled: 0, openRecent: 0 };
const base = { name: "Amina Benali", phone: "0555123456", history: clean, blocked: false, kits: 1 };

describe("score de risque des commandes", () => {
  it("client sans historique et saisie normale : risque faible, aucune raison", () => {
    expect(assessRisk(base)).toEqual({ level: "low", score: 0, reasons: [] });
  });

  it("numéro sur liste noire : toujours rouge", () => {
    const r = assessRisk({ ...base, blocked: true, history: { ...clean, delivered: 5 } });
    expect(r.level).toBe("high");
    expect(r.reasons[0]).toBe("Numéro sur la liste noire");
  });

  it("un colis déjà retourné : orange ; deux : rouge", () => {
    expect(assessRisk({ ...base, history: { ...clean, returned: 1 } }).level).toBe("medium");
    const two = assessRisk({ ...base, history: { ...clean, returned: 2 } });
    expect(two.level).toBe("high");
    expect(two.reasons).toContain("2 colis déjà retournés");
  });

  it("commandes déjà livrées : compensent un petit signal et sont citées", () => {
    const r = assessRisk({ ...base, name: "Amina", history: { ...clean, delivered: 1 } });
    expect(r.level).toBe("low");
    expect(r.reasons).toEqual(["Prénom ou nom seul", "+ 1 commande déjà livrée"]);
  });

  it("doublon en cours avec le même numéro : orange", () => {
    const r = assessRisk({ ...base, history: { ...clean, openRecent: 1 } });
    expect(r.level).toBe("medium");
    expect(r.reasons).toEqual(["Une autre commande en cours avec ce numéro"]);
  });

  it("nom et numéro fantaisistes : rouge", () => {
    expect(assessRisk({ ...base, name: "aaaa", phone: "0555555555" }).level).toBe("high");
  });

  it("score jamais négatif", () => {
    expect(assessRisk({ ...base, history: { ...clean, delivered: 3 } }).score).toBe(0);
  });

  it("noms suspects", () => {
    expect(nameProblem("Karim 2")).toBe("Nom avec des chiffres");
    expect(nameProblem("Al")).toBe("Nom trop court");
    expect(nameProblem("Saaaid Ali")).toBe("Nom avec une lettre répétée");
    expect(nameProblem("test test")).toBe("Nom de test");
    expect(nameProblem("Karim")).toBe("Prénom ou nom seul");
    expect(nameProblem("كريم بن علي")).toBeNull();
    expect(nameProblem("Nour El Houda Merabet")).toBeNull();
  });

  it("numéros peu crédibles", () => {
    expect(phoneProblem("0555555555")).toBe(true);
    expect(phoneProblem("0612345678")).toBe(true);
    expect(phoneProblem("0555123456")).toBe(false);
    expect(phoneProblem("+33612345670")).toBe(false);
  });
});

describe("totaux d'une commande corrigée", () => {
  it("recalcule articles, remise et frais", () => {
    expect(orderTotals([{ unitPriceMinor: 590000, quantity: 2 }, { unitPriceMinor: 80000, quantity: 1 }], 59000, 60000)).toEqual({ itemsMinor: 1260000, discountMinor: 59000, totalMinor: 1261000 });
  });
  it("frais à confirmer : non comptés", () => {
    expect(orderTotals([{ unitPriceMinor: 590000, quantity: 1 }], 0, null).totalMinor).toBe(590000);
  });
  it("remise plafonnée au montant des articles", () => {
    expect(orderTotals([{ unitPriceMinor: 10000, quantity: 1 }], 50000, 0)).toEqual({ itemsMinor: 10000, discountMinor: 10000, totalMinor: 0 });
  });
});
