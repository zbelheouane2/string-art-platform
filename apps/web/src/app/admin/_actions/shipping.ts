"use server";

import { revalidatePath } from "next/cache";
import { WILAYAS } from "@/config/wilayas";
import { requireAdmin } from "@/lib/admin/auth";
import { audit, go, str } from "@/lib/admin/actionHelpers";
import { createParcelForOrder } from "@/lib/admin/parcels";
import { getSetting, saveSetting } from "@/lib/settings";
import { CARRIER_ADAPTERS, CarrierError } from "@/lib/shipping";

const NUMBER_RE = /^DK-[0-9A-Z]{6}$/;
/** Identifiants : caractères visibles sans espace (les vrais identifiants n'en ont pas). */
const CRED_RE = /^[\x21-\x7e]{4,400}$/;

function carrierCode(form: FormData): string {
  const code = str(form, "code", 40);
  if (!CARRIER_ADAPTERS[code]) go("/admin/livraison", { erreur: "Cette société n'a pas d'API branchée." });
  return code;
}

/** Enregistre le compte API d'une société. Les champs secrets laissés vides gardent la valeur enregistrée. */
export async function saveCarrierApiAction(form: FormData): Promise<void> {
  const me = await requireAdmin("delivery");
  const code = carrierCode(form);
  const back = `/admin/livraison/${code}`;
  const all = await getSetting("carrierApi");
  const cur = all[code] ?? { enabled: false, apiId: "", apiToken: "", fromWilaya: "", lastTestAt: null, lastTestOk: null, lastSyncAt: null };
  const apiId = str(form, "apiId", 200) || cur.apiId;
  const apiToken = str(form, "apiToken", 400) || cur.apiToken;
  const fromWilaya = str(form, "fromWilaya", 2);
  const enabled = form.get("enabled") === "on";
  if (apiId && !CRED_RE.test(apiId)) go(back, { erreur: "Identifiant invalide : copiez-le tel quel, sans espace." });
  if (apiToken && !CRED_RE.test(apiToken)) go(back, { erreur: "Clé invalide : copiez-la telle quelle, sans espace." });
  if (fromWilaya && !WILAYAS.some((w) => w.code === fromWilaya)) go(back, { erreur: "Wilaya de départ inconnue." });
  if (enabled && (!apiId || !apiToken || !fromWilaya)) go(back, { erreur: "Renseignez les identifiants et la wilaya de départ avant d'activer le compte." });
  const changed = apiId !== cur.apiId || apiToken !== cur.apiToken;
  all[code] = { ...cur, apiId, apiToken, fromWilaya, enabled, ...(changed ? { lastTestOk: null, lastTestAt: null } : {}) };
  await saveSetting("carrierApi", all, me.actor);
  await audit(me.actor, "settings.carrier_api", code, { enabled, credentialsChanged: changed });
  go(back, { ok: "Compte API enregistré." });
}

/** Efface les identifiants enregistrés (compte fermé ou clé compromise). */
export async function clearCarrierApiAction(form: FormData): Promise<void> {
  const me = await requireAdmin("delivery");
  const code = carrierCode(form);
  const all = await getSetting("carrierApi");
  delete all[code];
  await saveSetting("carrierApi", all, me.actor);
  await audit(me.actor, "settings.carrier_api_cleared", code);
  go(`/admin/livraison/${code}`, { ok: "Identifiants effacés." });
}

export async function testCarrierApiAction(form: FormData): Promise<void> {
  const me = await requireAdmin("delivery");
  const code = carrierCode(form);
  const back = `/admin/livraison/${code}`;
  const all = await getSetting("carrierApi");
  const acc = all[code];
  if (!acc?.apiId || !acc.apiToken) go(back, { erreur: "Enregistrez d'abord les identifiants." });
  const provider = CARRIER_ADAPTERS[code].make({ apiId: acc!.apiId, apiToken: acc!.apiToken });
  let error: string | null = null;
  try {
    await provider.testConnection?.();
  } catch (e) {
    error = e instanceof CarrierError ? e.message : "Erreur inattendue pendant le test.";
  }
  all[code] = { ...acc!, lastTestOk: error === null, lastTestAt: new Date().toISOString() };
  await saveSetting("carrierApi", all, me.actor);
  await audit(me.actor, "settings.carrier_api_test", code, { ok: error === null });
  go(back, error ? { erreur: error } : { ok: `Connexion à ${CARRIER_ADAPTERS[code].label} réussie.` });
}

/** Bouton « Créer le colis » de la fiche commande. */
export async function createParcelAction(form: FormData): Promise<void> {
  const me = await requireAdmin("orders");
  const number = str(form, "number", 20);
  if (!NUMBER_RE.test(number)) go("/admin/commandes", { erreur: "Commande invalide." });
  const page = `/admin/commandes/${number}`;
  const r = await createParcelForOrder(number, me.actor);
  revalidatePath(page);
  go(page, r.ok ? { ok: `Colis créé : n° ${r.tracking}.` } : { erreur: r.error });
}

/** Action groupée : crée les colis des commandes cochées (confirmées, sans numéro de colis). */
export async function bulkCreateParcelsAction(form: FormData): Promise<void> {
  const me = await requireAdmin("orders");
  const back = String(form.get("back") ?? "");
  const list = back.startsWith("/admin/commandes?") || back === "/admin/commandes" ? back : "/admin/commandes";
  const numbers = [...new Set(form.getAll("n").map(String))].filter((n) => NUMBER_RE.test(n)).slice(0, 50);
  if (numbers.length === 0) go(list, { erreur: "Cochez au moins une commande." });
  const done: string[] = [];
  const errors: string[] = [];
  for (const n of numbers) {
    const r = await createParcelForOrder(n, me.actor);
    if (r.ok) done.push(n);
    else errors.push(r.error);
  }
  const ok = done.length ? `${done.length} colis créé(s).` : "";
  go(list, errors.length ? { ...(ok ? { ok } : {}), erreur: `${errors.length} échec(s) : ${errors.slice(0, 3).join(" · ")}${errors.length > 3 ? " …" : ""}` } : { ok: ok || "Aucun colis créé." });
}
