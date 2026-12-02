import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { COUNTDOWN_DAYS, promoHeadline, promoTimeLeft } from "@/lib/promoRules";

describe("badge promo du site", () => {
  it("annonce un pourcentage, un montant ou la livraison offerte", () => {
    expect(promoHeadline({ kind: "PERCENT", scope: "ORDER", value: 10, currency: null })).toEqual({ type: "percent", value: 10 });
    expect(promoHeadline({ kind: "PERCENT", scope: "SHIPPING", value: 50, currency: null })).toEqual({ type: "percent", value: 50 });
    expect(promoHeadline({ kind: "PERCENT", scope: "SHIPPING", value: 100, currency: null })).toEqual({ type: "freeShipping" });
    expect(promoHeadline({ kind: "FIXED", scope: "KIT", value: 50000, currency: "DZD" })).toEqual({ type: "amount", amountMinor: 50000, currency: "DZD" });
  });

  it("compte à rebours seulement les derniers jours", () => {
    const now = new Date("2026-12-02T10:00:00Z");
    expect(promoTimeLeft(null, now)).toBeNull();
    expect(promoTimeLeft("2026-12-01T10:00:00Z", now)).toBeNull();
    expect(promoTimeLeft(new Date(now.getTime() + (COUNTDOWN_DAYS + 1) * 86_400_000), now)).toBeNull();
    expect(promoTimeLeft("2026-12-04T15:30:00Z", now)).toEqual({ days: 2, hours: 5, minutes: 30 });
    expect(promoTimeLeft("2026-12-02T10:00:20Z", now)).toEqual({ days: 0, hours: 0, minutes: 1 });
  });

  it("textes présents dans les trois langues", () => {
    const keys = (o: object, p = ""): string[] =>
      Object.entries(o).flatMap(([k, v]) => (typeof v === "object" ? keys(v, `${p}${k}.`) : [`${p}${k}`]));
    const [fr, en, ar] = ["fr", "en", "ar"].map((l) => JSON.parse(readFileSync(`messages/${l}.json`, "utf8")).promoBadge);
    expect(keys(en).sort()).toEqual(keys(fr).sort());
    expect(keys(ar).sort()).toEqual(keys(fr).sort());
  });
});
