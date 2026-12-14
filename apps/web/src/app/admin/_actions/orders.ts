"use server";

import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { WILAYAS } from "@/config/wilayas";
import { requireAdmin } from "@/lib/admin/auth";
import { audit, go, str } from "@/lib/admin/actionHelpers";
import { isErasedAddress } from "@/lib/admin/erasure";
import { createManualOrder } from "@/lib/admin/manualOrder";
import { orderTotals } from "@/lib/admin/orderEdit";
import { changeOrderStatus, ORDER_STATUSES } from "@/lib/admin/orderStatus";
import { orderPhones } from "@/lib/admin/riskData";
import { db } from "@/lib/db";
import { normalizeDzPhone, normalizeIntlPhone } from "@/lib/orderSchema";
import { parseCode } from "@/lib/codes";

const NUMBER_RE = /^DK-[0-9A-Z]{6}$/;
const page = (number: string) => `/admin/commandes/${number}`;

function orderNumberFrom(form: FormData): string {
  const number = str(form, "number", 20);
  if (!NUMBER_RE.test(number)) go("/admin/commandes", { erreur: "Commande invalide." });
  return number;
}

/* ---------------- Notes internes ---------------- */

export async function addOrderNoteAction(form: FormData): Promise<void> {
  const me = await requireAdmin("orders");
  const number = orderNumberFrom(form);
  const body = str(form, "body", 1000);
  if (!body) go(page(number), { erreur: "La note est vide." });
  const order = await db().order.findUnique({ where: { number }, select: { id: true } });
  if (!order) go("/admin/commandes", { erreur: "Commande introuvable." });
  await db().orderNote.create({ data: { orderId: order!.id, author: me.actor, body } });
  // Journal : jamais le texte de la note (il peut citer le client).
  await audit(me.actor, "order.note", number);
  go(page(number), { ok: "Note ajoutée." });
}

export async function deleteOrderNoteAction(form: FormData): Promise<void> {
  const me = await requireAdmin("orders");
  const number = orderNumberFrom(form);
  const id = str(form, "id", 40);
  // Chacun retire ses notes ; l'administrateur peut retirer toutes celles de la commande.
  const done = await db().orderNote.deleteMany({ where: { id, order: { number }, ...(me.role === "ADMIN" ? {} : { author: me.actor }) } });
  if (done.count === 0) go(page(number), { erreur: "Note introuvable, ou écrite par quelqu'un d'autre." });
  await audit(me.actor, "order.note_deleted", number);
  go(page(number), { ok: "Note retirée." });
}

/* ---------------- Liste noire ---------------- */

export async function blockPhoneAction(form: FormData): Promise<void> {
  const me = await requireAdmin("orders");
  const number = orderNumberFrom(form);
  const reason = str(form, "reason", 200) || null;
  const o = await db().order.findUnique({ where: { number }, select: { shippingAddress: true, customer: { select: { fullName: true, phone: true } } } });
  if (!o) go("/admin/commandes", { erreur: "Commande introuvable." });
  const phones = orderPhones(o!);
  if (phones.length === 0) go(page(number), { erreur: "Aucun numéro sur cette commande." });
  for (const phone of phones) {
    await db().blockedPhone.upsert({ where: { phone }, update: { reason, createdBy: me.actor }, create: { phone, reason, createdBy: me.actor } });
  }
  await audit(me.actor, "order.phone_blocked", number, { phones: phones.length });
  go(page(number), { ok: "Numéro mis sur liste noire : ses commandes seront signalées en rouge." });
}

export async function unblockPhoneAction(form: FormData): Promise<void> {
  const me = await requireAdmin("orders");
  const number = orderNumberFrom(form);
  const o = await db().order.findUnique({ where: { number }, select: { shippingAddress: true, customer: { select: { fullName: true, phone: true } } } });
  if (!o) go("/admin/commandes", { erreur: "Commande introuvable." });
  await db().blockedPhone.deleteMany({ where: { phone: { in: orderPhones(o!) } } });
  await audit(me.actor, "order.phone_unblocked", number);
  go(page(number), { ok: "Numéro retiré de la liste noire." });
}

/* ---------------- Modification ---------------- */

const editSchema = z.object({
  fullName: z.string().trim().min(3, "Nom : 3 caractères au moins.").max(80, "Nom trop long."),
  phone: z.string().trim(),
  wilaya: z.string().refine((v) => WILAYAS.some((w) => w.code === v), "Wilaya inconnue."),
  commune: z.string().trim().min(1, "Commune obligatoire.").max(80, "Commune trop longue."),
  note: z.string().trim().max(300, "Note du client : 300 caractères au plus."),
  /** Frais en dinars ; vide = à confirmer. */
  fee: z
    .string()
    .trim()
    .refine((v) => v === "" || /^\d{1,6}$/.test(v), "Frais de livraison : un montant en dinars, sans virgule (ou vide si à confirmer)."),
});

/**
 * Corrige une commande : destinataire, adresse, note du client, frais de
 * livraison et, tant qu'elle n'est pas confirmée, les quantités. Le total est
 * recalculé (la remise déjà accordée est gardée, sans dépasser les articles).
 */
export async function updateOrderAction(form: FormData): Promise<void> {
  const me = await requireAdmin("orders");
  const number = orderNumberFrom(form);
  const back = page(number);
  const o = await db().order.findUnique({ where: { number }, include: { items: { include: { product: true } }, payments: true } });
  if (!o) go("/admin/commandes", { erreur: "Commande introuvable." });
  const order = o!;
  if (isErasedAddress(order.shippingAddress)) go(back, { erreur: "Données effacées : cette commande ne peut plus être modifiée." });
  if (order.status !== "PENDING" && order.status !== "CONFIRMED") go(back, { erreur: "Seules les commandes à confirmer ou confirmées peuvent être modifiées." });
  const p = editSchema.safeParse({ fullName: str(form, "fullName", 200), phone: str(form, "phone", 40), wilaya: str(form, "wilaya", 4), commune: str(form, "commune", 200), note: str(form, "note", 1000), fee: str(form, "fee", 20) });
  if (!p.success) go(back, { erreur: p.error.issues[0]?.message ?? "Saisie invalide." });
  const v = p.data!;
  const a = order.shippingAddress as { recipient?: { fullName?: string; phone?: string }; wilaya?: string; commune?: string; note?: string; gift?: unknown };
  // Destinataire en Algérie (même pour un cadeau) : numéro algérien ; un ancien numéro international reste accepté.
  const phone = normalizeDzPhone(v.phone) ?? (v.phone === a.recipient?.phone ? normalizeIntlPhone(v.phone) : null);
  if (!phone) go(back, { erreur: "Téléphone invalide : un mobile algérien (05, 06 ou 07, 10 chiffres)." });

  // Quantités : seulement avant confirmation (le stock est retiré à la confirmation).
  const quantities = new Map(order.items.map((i) => [i.id, i.quantity]));
  if (order.status === "PENDING") {
    for (const i of order.items) {
      const raw = form.get(`qty_${i.id}`);
      if (raw === null) continue;
      const q = Number(raw);
      const min = i.product.kind === "KIT" ? 1 : 0;
      if (!Number.isInteger(q) || q < min || q > 20) go(back, { erreur: `Quantité invalide pour ${(i.product.names as { fr?: string }).fr ?? "un article"} (${min} à 20).` });
      quantities.set(i.id, q);
    }
  }
  const feeMinor = v.fee === "" ? null : Number(v.fee) * 100;
  const totals = orderTotals(
    order.items.map((i) => ({ unitPriceMinor: i.unitPriceMinor, quantity: quantities.get(i.id)! })),
    order.discountMinor,
    feeMinor,
  );
  const address = { ...(order.shippingAddress as Prisma.JsonObject), recipient: { ...(a.recipient ?? {}), fullName: v.fullName, phone: phone! }, wilaya: v.wilaya, commune: v.commune, note: v.note };
  const changed = [
    v.fullName !== a.recipient?.fullName && "nom",
    phone !== a.recipient?.phone && "téléphone",
    v.wilaya !== a.wilaya && "wilaya",
    v.commune !== a.commune && "commune",
    v.note !== (a.note ?? "") && "note du client",
    feeMinor !== order.deliveryFeeMinor && "frais de livraison",
    order.items.some((i) => quantities.get(i.id) !== i.quantity) && "quantités",
  ].filter(Boolean) as string[];
  if (changed.length === 0) go(back, { ok: "Aucun changement." });

  await db().$transaction(async (tx) => {
    for (const i of order.items) {
      const q = quantities.get(i.id)!;
      if (q === i.quantity) continue;
      if (q === 0) await tx.orderItem.delete({ where: { id: i.id } });
      else await tx.orderItem.update({ where: { id: i.id }, data: { quantity: q } });
    }
    await tx.order.update({ where: { id: order.id }, data: { shippingAddress: address, deliveryFeeMinor: feeMinor, discountMinor: totals.discountMinor, totalMinor: totals.totalMinor } });
    await tx.payment.updateMany({ where: { orderId: order.id, status: "PENDING" }, data: { amountMinor: totals.totalMinor } });
  });
  // Journal : les champs modifiés et les montants, jamais les nouvelles valeurs personnelles.
  await audit(me.actor, "order.edit", number, { fields: changed, totalMinor: totals.totalMinor, deliveryFeeMinor: feeMinor });
  const sheet = order.sheetSentAt ? " Pensez à corriger aussi la ligne dans la Google Sheet." : "";
  go(back, { ok: `Commande modifiée (${changed.join(", ")}).${sheet}` });
}

/* ---------------- Saisie manuelle ---------------- */

/** Commande reçue hors du site (WhatsApp, Instagram, téléphone…). Renvoie l'erreur à afficher, ou ouvre la fiche créée. */
export async function createManualOrderAction(_: string | null, form: FormData): Promise<string | null> {
  const me = await requireAdmin("orders");
  const options = form
    .getAll("option")
    .map(String)
    .map((slug) => ({ slug: slug.slice(0, 40), quantity: Number(form.get(`opt_${slug.slice(0, 40)}`) ?? 0) }));
  const r = await createManualOrder(
    {
      fullName: str(form, "fullName", 200),
      phone: str(form, "phone", 40),
      wilaya: str(form, "wilaya", 4),
      commune: str(form, "commune", 200),
      note: str(form, "note", 1000),
      delivery: str(form, "delivery", 60),
      quantity: str(form, "quantity", 4),
      options,
      fee: str(form, "fee", 20),
      source: str(form, "source", 20) as never,
      confirmed: form.get("confirmed") === "on",
    },
    me.actor,
  );
  if (!r.ok) return r.error;
  go(page(r.number), { ok: `Commande ${r.number} enregistrée.` });
  return null;
}

/* ---------------- Actions groupées ---------------- */

/** Change l'état de plusieurs commandes cochées dans la liste (stock et Google Sheet suivent, comme à l'unité). */
export async function bulkStatusAction(form: FormData): Promise<void> {
  const me = await requireAdmin("orders");
  const back = String(form.get("back") ?? "");
  const list = back.startsWith("/admin/commandes?") || back === "/admin/commandes" ? back : "/admin/commandes";
  const numbers = [...new Set(form.getAll("n").map(String))].filter((n) => NUMBER_RE.test(n)).slice(0, 100);
  const status = z.enum(ORDER_STATUSES).safeParse(form.get("bulkStatus"));
  if (numbers.length === 0) go(list, { erreur: "Cochez au moins une commande." });
  if (!status.success) go(list, { erreur: "Choisissez le nouvel état." });
  let changed = 0;
  for (const n of numbers) if ((await changeOrderStatus(n, status.data!, me.actor)) === "ok") changed++;
  go(list, { ok: `${changed} commande(s) passée(s) à « ${STATUS_LABEL[status.data!]} ».` });
}

const STATUS_LABEL: Record<string, string> = { PENDING: "À confirmer", CONFIRMED: "Confirmée", SHIPPED: "Expédiée", DELIVERED: "Livrée", CANCELLED: "Annulée", RETURNED: "Retournée" };

/* ---------------- Code d'activation du colis ---------------- */

/** Relie le code glissé dans le colis à la commande : l'admin suit ensuite le portrait du client. */
export async function linkCodeAction(form: FormData): Promise<void> {
  const me = await requireAdmin("orders");
  const number = orderNumberFrom(form);
  const parsed = parseCode(str(form, "code", 30));
  if (!parsed.ok) go(page(number), { erreur: "Code d'activation invalide (format XXXX-XXXX, vérifiez chaque caractère)." });
  const code = parsed.ok ? parsed.code : "";
  const [ac, order] = await Promise.all([
    db().activationCode.findUnique({ where: { code }, include: { orderItem: { include: { order: { select: { number: true } } } } } }),
    db().order.findUnique({ where: { number }, include: { items: { include: { product: true } } } }),
  ]);
  if (!order) go("/admin/commandes", { erreur: "Commande introuvable." });
  if (!ac) go(page(number), { erreur: `Le code ${code} n'existe pas dans la base (Codes d'activation).` });
  if (ac!.orderItem && ac!.orderItem.order.number !== number) go(page(number), { erreur: `Le code ${code} est déjà relié à la commande ${ac!.orderItem.order.number}.` });
  const kit = order!.items.find((i) => i.product.kind === "KIT");
  if (!kit) go(page(number), { erreur: "Cette commande n'a pas de kit." });
  await db().activationCode.update({ where: { code }, data: { orderItemId: kit!.id } });
  await audit(me.actor, "order.code_linked", number, { code });
  go(page(number), { ok: `Code ${code} relié à la commande.` });
}

export async function unlinkCodeAction(form: FormData): Promise<void> {
  const me = await requireAdmin("orders");
  const number = orderNumberFrom(form);
  const code = str(form, "code", 20);
  const done = await db().activationCode.updateMany({ where: { code, orderItem: { order: { number } } }, data: { orderItemId: null } });
  if (done.count === 0) go(page(number), { erreur: "Code introuvable sur cette commande." });
  await audit(me.actor, "order.code_unlinked", number, { code });
  go(page(number), { ok: `Code ${code} détaché de la commande.` });
}
