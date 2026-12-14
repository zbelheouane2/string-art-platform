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

import { computeDetailStats } from "@/lib/admin/statsCalc";

describe("statistiques détaillées", () => {
  const o = (status: string, wilaya: string, source = "site", items = [{ slug: "kit", quantity: 1 }]) => ({ status, wilaya, source, totalMinor: 550000, feeMinor: 60000, items });
  const orders = [o("DELIVERED", "16"), o("RETURNED", "16"), o("CANCELLED", "16"), o("PENDING", "16"), o("DELIVERED", "31", "instagram", [{ slug: "kit", quantity: 1 }, { slug: "support", quantity: 2 }])];

  it("taux de confirmation et de retour par wilaya", () => {
    const s = computeDetailStats(orders);
    expect(s.wilayas[0]).toEqual({ wilaya: "16", orders: 4, confirmRate: 67, returnRate: 50 });
    expect(s.wilayas[1]).toEqual({ wilaya: "31", orders: 1, confirmRate: 100, returnRate: 0 });
  });

  it("origines : commandes et montants, sans les annulées ni les retours", () => {
    expect(computeDetailStats(orders).sources).toEqual([
      ["site", { orders: 2, revenue: 1100000 }],
      ["instagram", { orders: 1, revenue: 550000 }],
    ]);
  });

  it("marge : seulement si tous les articles vendus ont un coût", () => {
    expect(computeDetailStats(orders, { kit: 200000 }).marginMinor).toBeNull();
    const s = computeDetailStats(orders, { kit: 200000, support: 30000 });
    expect(s.salesMinor).toBe(3 * 490000);
    expect(s.costMinor).toBe(3 * 200000 + 2 * 30000);
    expect(s.marginMinor).toBe(3 * 490000 - 660000);
  });
});

import { alertsToSend, detectAlerts } from "@/lib/admin/alerts";

describe("alertes automatiques", () => {
  const cfg = { lowStock: 5, promoUsedPercent: 80, pendingHours: 24 };
  const calm = { stock: [{ slug: "kit", name: "Kit", quantity: 40, soldOut: false }], promos: [{ code: "AID", uses: 10, maxUses: 100 }], ordersLast24h: 6, dailyAverage14d: 5, sheetMissing: 0, pendingOld: 0 };

  it("rien à signaler", () => {
    expect(detectAlerts(calm, cfg)).toEqual([]);
  });

  it("stock bas, rupture, code presque épuisé, Google Sheet, commandes en attente", () => {
    const keys = detectAlerts(
      { ...calm, stock: [{ slug: "kit", name: "Kit", quantity: 3, soldOut: false }, { slug: "bougie", name: "Bougie", quantity: 0, soldOut: true }], promos: [{ code: "AID", uses: 85, maxUses: 100 }, { code: "FIN", uses: 50, maxUses: 50 }], sheetMissing: 2, pendingOld: 4 },
      cfg,
    ).map((a) => a.key);
    expect(keys).toEqual(["stock-low:kit:3", "stock-out:bougie", "promo-almost:AID", "promo-done:FIN", "sheet-missing", "pending-old:4"]);
  });

  it("chute des ventes : seulement pour une boutique qui vend régulièrement", () => {
    expect(detectAlerts({ ...calm, ordersLast24h: 1 }, cfg).map((a) => a.key)).toEqual(["sales-drop"]);
    expect(detectAlerts({ ...calm, ordersLast24h: 0, dailyAverage14d: 1 }, cfg)).toEqual([]);
  });

  it("une alerte déjà envoyée attend le délai de répétition", () => {
    const a = detectAlerts({ ...calm, sheetMissing: 1 }, cfg);
    const now = new Date("2026-12-14T12:00:00Z");
    expect(alertsToSend(a, {}, now, 24)).toHaveLength(1);
    expect(alertsToSend(a, { "sheet-missing": "2026-12-14T02:00:00Z" }, now, 24)).toHaveLength(0);
    expect(alertsToSend(a, { "sheet-missing": "2026-12-13T11:00:00Z" }, now, 24)).toHaveLength(1);
  });
});
