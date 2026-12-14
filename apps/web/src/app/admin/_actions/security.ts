"use server";

import { revalidatePath } from "next/cache";
import { OWNER_UID, requireAdmin } from "@/lib/admin/auth";
import { audit, go, str } from "@/lib/admin/actionHelpers";
import { readOwnerTotp, writeOwnerTotp } from "@/lib/admin/ownerTotp";
import { hashRecovery, newRecoveryCodes, newTotpSecret, verifyTotp } from "@/lib/admin/totp";

const PAGE = "/admin/securite";

async function requireOwner() {
  const me = await requireAdmin("users");
  if (me.uid !== OWNER_UID) go("/admin", { erreur: "Réservé au propriétaire (connexion « admin »)." });
  return me;
}

/** Étape 1 : nouveau secret, pas encore actif (il faut d'abord taper un code). */
export async function startTotpAction(): Promise<void> {
  const me = await requireOwner();
  const cur = await readOwnerTotp();
  if (cur.enabled) go(PAGE, { erreur: "La double vérification est déjà active." });
  await writeOwnerTotp({ secret: newTotpSecret(), enabled: false, recovery: [], enabledAt: null }, me.actor);
  revalidatePath(PAGE);
  go(PAGE, { ok: "Scannez le code QR avec votre application, puis tapez le code affiché." });
}

export type TotpConfirmState = { error: string | null; codes: string[] | null };

/** Étape 2 : premier code juste → activée ; les codes de secours sont montrés une seule fois. */
export async function confirmTotpAction(_: TotpConfirmState, form: FormData): Promise<TotpConfirmState> {
  const me = await requireOwner();
  const cur = await readOwnerTotp();
  if (!cur.secret || cur.enabled) return { error: "Recommencez l'activation.", codes: null };
  if (!verifyTotp(cur.secret, str(form, "code", 10))) return { error: "Code incorrect. Vérifiez l'heure du téléphone et tapez le code affiché maintenant.", codes: null };
  const codes = newRecoveryCodes();
  await writeOwnerTotp({ ...cur, enabled: true, recovery: codes.map(hashRecovery), enabledAt: new Date().toISOString() }, me.actor);
  await audit(me.actor, "admin.totp_enabled", "admin");
  return { error: null, codes };
}

export async function disableTotpAction(form: FormData): Promise<void> {
  const me = await requireOwner();
  const cur = await readOwnerTotp();
  if (!cur.enabled) go(PAGE, { erreur: "La double vérification n'est pas active." });
  if (!verifyTotp(cur.secret, str(form, "code", 10))) go(PAGE, { erreur: "Code incorrect : la double vérification reste active." });
  await writeOwnerTotp({ secret: "", enabled: false, recovery: [], enabledAt: null }, me.actor);
  await audit(me.actor, "admin.totp_disabled", "admin");
  go(PAGE, { ok: "Double vérification désactivée." });
}

export async function cancelTotpAction(): Promise<void> {
  const me = await requireOwner();
  const cur = await readOwnerTotp();
  if (!cur.enabled) await writeOwnerTotp({ secret: "", enabled: false, recovery: [], enabledAt: null }, me.actor);
  revalidatePath(PAGE);
  go(PAGE, { ok: "Activation annulée." });
}

export async function newRecoveryCodesAction(_: TotpConfirmState, form: FormData): Promise<TotpConfirmState> {
  const me = await requireOwner();
  const cur = await readOwnerTotp();
  if (!cur.enabled) return { error: "La double vérification n'est pas active.", codes: null };
  if (!verifyTotp(cur.secret, str(form, "code", 10))) return { error: "Code incorrect.", codes: null };
  const codes = newRecoveryCodes();
  await writeOwnerTotp({ ...cur, recovery: codes.map(hashRecovery) }, me.actor);
  await audit(me.actor, "admin.recovery_codes", "admin");
  return { error: null, codes };
}
