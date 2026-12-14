import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Double vérification (TOTP, RFC 6238) : code à 6 chiffres qui change toutes
 * les 30 secondes, donné par une application (Google Authenticator, Microsoft
 * Authenticator, 2FAS…). Sans dépendance externe.
 */
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s: string): Buffer {
  const clean = s.toUpperCase().replace(/[\s=]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const c of clean) {
    const i = B32.indexOf(c);
    if (i < 0) throw new Error("base32");
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export const newTotpSecret = () => base32Encode(randomBytes(20));

export function totpAt(secret: string, counter: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = createHmac("sha1", base32Decode(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, "0");
}

/** Code valable maintenant (avec une tolérance de 30 s avant et après pour l'horloge du téléphone). */
export function verifyTotp(secret: string, input: string, now = Date.now()): boolean {
  const code = input.replace(/\s/g, "");
  if (!/^\d{6}$/.test(code) || !secret) return false;
  const t = Math.floor(now / 30_000);
  return [t - 1, t, t + 1].some((c) => timingSafeEqual(Buffer.from(totpAt(secret, c)), Buffer.from(code)));
}

/** Adresse à scanner (QR code) par l'application d'authentification. */
export function otpauthUrl(secret: string, label: string, issuer: string): string {
  return `otpauth://totp/${encodeURIComponent(`${issuer}:${label}`)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

/** Codes de secours à usage unique (téléphone perdu) : affichés une fois, gardés en empreinte. */
export function newRecoveryCodes(n = 8): string[] {
  return Array.from({ length: n }, () => {
    const raw = base32Encode(randomBytes(7)).slice(0, 10);
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
}

export const hashRecovery = (code: string) => createHash("sha256").update(`dk-recovery:${code.toUpperCase().replace(/[\s-]/g, "")}`).digest("hex");
