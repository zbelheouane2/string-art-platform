import "server-only";
import { db } from "@/lib/db";
import { ownerTotpSchema, type OwnerTotp } from "@/lib/settingsSchemas";
import { hashRecovery, verifyTotp } from "./totp";

const EMPTY: OwnerTotp = { secret: "", enabled: false, recovery: [], enabledAt: null };

/**
 * Réglage de double vérification lu directement en base : si la base ne répond
 * pas, l'erreur remonte (la connexion échoue) au lieu de désactiver la vérification.
 */
export async function readOwnerTotp(): Promise<OwnerTotp> {
  const row = await db().setting.findUnique({ where: { key: "ownerTotp" } });
  if (!row) return EMPTY;
  const p = ownerTotpSchema.safeParse(row.value);
  // Valeur abîmée : on reste prudent si elle semblait activée.
  if (!p.success) throw new Error("réglage de double vérification illisible");
  return p.data;
}

export async function writeOwnerTotp(value: OwnerTotp, updatedBy: string): Promise<void> {
  const v = ownerTotpSchema.parse(value);
  await db().setting.upsert({ where: { key: "ownerTotp" }, update: { value: v, updatedBy }, create: { key: "ownerTotp", value: v, updatedBy } });
}

/** Vérifie le code à 6 chiffres, ou consomme un code de secours. */
export async function checkOwnerSecondFactor(input: string): Promise<"ok" | "recovery" | "bad"> {
  const cfg = await readOwnerTotp();
  if (!cfg.enabled) return "ok";
  if (verifyTotp(cfg.secret, input)) return "ok";
  const h = hashRecovery(input);
  if (/^[A-Z2-7]{5}-?[A-Z2-7]{5}$/i.test(input.trim()) && cfg.recovery.includes(h)) {
    await writeOwnerTotp({ ...cfg, recovery: cfg.recovery.filter((r) => r !== h) }, "admin");
    return "recovery";
  }
  return "bad";
}
