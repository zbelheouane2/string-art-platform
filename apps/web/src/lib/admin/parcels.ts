import "server-only";
import { db } from "@/lib/db";
import { getSetting, saveSetting } from "@/lib/settings";
import { CarrierError, providerFor } from "@/lib/shipping";
import { changeOrderStatus } from "./orderStatus";
import { nextOrderStatus, parcelFromOrder } from "./parcelBuild";

const ORDER_INCLUDE = { deliveryMethod: true, items: { include: { product: true } }, payments: { include: { paymentMethod: true } } } as const;

export type ParcelResult = { ok: true; tracking: string } | { ok: false; error: string };

/** Crée le colis d'une commande confirmée chez son transporteur et enregistre le numéro de colis. */
export async function createParcelForOrder(number: string, actor: string): Promise<ParcelResult> {
  const order = await db().order.findUnique({ where: { number }, include: ORDER_INCLUDE });
  if (!order) return { ok: false, error: "Commande introuvable." };
  if (order.status !== "CONFIRMED") return { ok: false, error: `${number} : seules les commandes confirmées peuvent partir en colis.` };
  if (order.trackingNumber) return { ok: false, error: `${number} a déjà un numéro de colis.` };
  const code = order.deliveryMethod?.provider ?? "";
  const accounts = await getSetting("carrierApi");
  const provider = providerFor(code, accounts[code]);
  if (!provider) return { ok: false, error: `${number} : pas de compte API actif pour cette société (Livraison > ${code || "société"}).` };
  try {
    const { trackingNumber } = await provider.createParcel(parcelFromOrder(order, accounts[code]!.fromWilaya));
    await db().order.update({ where: { number }, data: { trackingNumber } });
    await db().auditLog.create({ data: { actor, action: "order.parcel_created", target: number, meta: { carrier: code, tracking: trackingNumber } } });
    return { ok: true, tracking: trackingNumber };
  } catch (e) {
    const msg = e instanceof CarrierError ? e.message : "Erreur inattendue pendant la création du colis.";
    // Jamais le détail de la commande dans le journal : numéro et société seulement.
    console.error(`[livraison] colis non créé pour ${number} (${code})`, e instanceof CarrierError ? `HTTP ${e.httpStatus ?? "-"}` : e instanceof Error ? e.name : "");
    return { ok: false, error: `${number} : ${msg}` };
  }
}

/**
 * Synchronise l'état des colis en cours (confirmés avec numéro, ou expédiés)
 * avec les transporteurs ayant un compte API. Appelé par le ménage périodique.
 */
export async function syncParcelStatuses(limit = 60): Promise<{ checked: number; changed: number }> {
  const accounts = await getSetting("carrierApi");
  const codes = Object.keys(accounts).filter((c) => providerFor(c, accounts[c])?.parcelStatus);
  if (codes.length === 0) return { checked: 0, changed: 0 };
  const orders = await db().order.findMany({
    where: { status: { in: ["CONFIRMED", "SHIPPED"] }, trackingNumber: { not: null }, deliveryMethod: { provider: { in: codes } } },
    select: { number: true, status: true, trackingNumber: true, deliveryMethod: { select: { provider: true } } },
    orderBy: { updatedAt: "asc" },
    take: limit,
  });
  let changed = 0;
  for (const o of orders) {
    const code = o.deliveryMethod!.provider;
    try {
      const { status } = await providerFor(code, accounts[code])!.parcelStatus!(o.trackingNumber!);
      const next = nextOrderStatus(o.status, status);
      if (next && (await changeOrderStatus(o.number, next, `transporteur:${code}`)) === "ok") changed++;
    } catch (e) {
      console.error(`[livraison] suivi impossible pour ${o.number} (${code})`, e instanceof CarrierError ? e.message : e instanceof Error ? e.name : "");
    }
  }
  const now = new Date().toISOString();
  const fresh = await getSetting("carrierApi");
  for (const c of codes) if (fresh[c]) fresh[c] = { ...fresh[c], lastSyncAt: now };
  await saveSetting("carrierApi", fresh, "système");
  return { checked: orders.length, changed };
}
