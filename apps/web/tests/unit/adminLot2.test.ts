import { describe, expect, it } from "vitest";
import { base32Decode, base32Encode, hashRecovery, newRecoveryCodes, otpauthUrl, totpAt, verifyTotp } from "@/lib/admin/totp";
import { portraitStage, reviewRequestMessage, weavingPercent } from "@/lib/admin/portraitFollowUp";

describe("double vérification (TOTP)", () => {
  // Vecteur de la RFC 6238 (SHA-1, clé « 12345678901234567890 »), ramené à 6 chiffres.
  const secret = base32Encode(Buffer.from("12345678901234567890"));
  it("base32 aller-retour", () => {
    expect(secret).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(base32Decode(secret).toString()).toBe("12345678901234567890");
  });
  it("codes de la RFC 6238", () => {
    expect(totpAt(secret, Math.floor(59 / 30))).toBe("287082");
    expect(totpAt(secret, Math.floor(1111111109 / 30))).toBe("081804");
    expect(totpAt(secret, Math.floor(2000000000 / 30))).toBe("279037");
  });
  it("tolère 30 s d'écart d'horloge, pas plus", () => {
    const now = 1111111109_000;
    expect(verifyTotp(secret, "081804", now)).toBe(true);
    expect(verifyTotp(secret, "081 804", now + 30_000)).toBe(true);
    expect(verifyTotp(secret, "081804", now + 90_000)).toBe(false);
    expect(verifyTotp(secret, "12345", now)).toBe(false);
    expect(verifyTotp("", "081804", now)).toBe(false);
  });
  it("adresse à scanner et codes de secours", () => {
    expect(otpauthUrl("ABC", "admin", "Deekra admin")).toBe("otpauth://totp/Deekra%20admin%3Aadmin?secret=ABC&issuer=Deekra%20admin&algorithm=SHA1&digits=6&period=30");
    const codes = newRecoveryCodes();
    expect(codes).toHaveLength(8);
    expect(new Set(codes).size).toBe(8);
    for (const c of codes) expect(c).toMatch(/^[A-Z2-7]{5}-[A-Z2-7]{5}$/);
    expect(hashRecovery(codes[0].toLowerCase().replace("-", " "))).toBe(hashRecovery(codes[0]));
  });
});

describe("suivi des portraits", () => {
  const base = { code: "ABCD-EFGH", redeemedAt: new Date(), chosen: null };
  it("étapes", () => {
    expect(portraitStage({ ...base, redeemedAt: null })).toBe("unused");
    expect(portraitStage(base)).toBe("activated");
    expect(portraitStage({ ...base, chosen: { guideStep: 0, lines: 2000, guideDoneAt: null } })).toBe("chosen");
    expect(portraitStage({ ...base, chosen: { guideStep: 500, lines: 2000, guideDoneAt: null } })).toBe("weaving");
    expect(portraitStage({ ...base, chosen: { guideStep: 2000, lines: 2000, guideDoneAt: new Date() } })).toBe("finished");
  });
  it("avancement", () => {
    expect(weavingPercent({ ...base, chosen: { guideStep: 500, lines: 2000, guideDoneAt: null } })).toBe(25);
    expect(weavingPercent({ ...base, chosen: { guideStep: 2000, lines: 2000, guideDoneAt: null } })).toBe(99);
    expect(weavingPercent({ ...base, chosen: { guideStep: 1, lines: null, guideDoneAt: null } })).toBeNull();
  });
  it("demande d'avis dans la langue du client, avec le lien de la page de suivi", () => {
    const fr = reviewRequestMessage({ number: "DK-ABC123", locale: "fr", fullName: "Amina Benali", finished: true });
    expect(fr).toContain("Bonjour Amina,");
    expect(fr).toContain("Bravo pour votre portrait");
    expect(fr).toMatch(/\/fr\/suivi$/m);
    expect(reviewRequestMessage({ number: "DK-ABC123", locale: "ar", fullName: "أمينة", finished: false })).toContain("DK-ABC123");
    expect(reviewRequestMessage({ number: "DK-ABC123", locale: "en", fullName: "Sam", finished: false })).toContain("/en/suivi");
  });
});
