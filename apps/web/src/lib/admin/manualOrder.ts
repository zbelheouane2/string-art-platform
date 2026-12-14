import "server-only";
import { z } from "zod";
import { WILAYAS } from "@/config/wilayas";
import { db } from "@/lib/db";
import { orderRow, sendOrderToSheet } from "@/lib/notify/orderSheet";
import { normalizeDzPhone } from "@/lib/orderSchema";
import { checkoutOptions, orderNumber } from "@/lib/orders";
import { NOT_SERVED, deliveryFee } from "@/lib/shipping/fee";
import { orderTotals } from "./orderEdit";
import { changeOrderStatus } from "./orderStatus";

import { MANUAL_SOURCES } from "./sourceLabels";

export { MANUAL_SOURCES, SOURCE_FR } from "./sourceLabels";

export const manualOrderSchema = z.object({
  fullName: z.string().trim().min(3, "Nom : 3 caractères au moins.").max(80, "Nom trop long."),
  phone: z
    .string()
    .trim()
    .transform((v, ctx) => normalizeDzPhone(v) ?? (ctx.addIssue({ code: "custom", message: "Téléphone invalide : un mobile algérien (05, 06 ou 07, 10 chiffres)." }), z.NEVER)),
  wilaya: z.string().refine((v) => WILAYAS.some((w) => w.code === v), "Choisissez la wilaya."),
  commune: z.string().trim().min(1, "Commune obligatoire.").max(80, "Commune trop longue."),
  note: z.string().trim().max(300, "Note : 300 caractères au plus."),
  delivery: z.string().min(1, "Choisissez le mode de livraison."),
  quantity: z.coerce.number().int().min(1, "Au moins 1 kit.").max(20, "20 kits au plus."),
  options: z.array(z.object({ slug: z.string(), quantity: z.number().int().min(0).max(20) })),
  /** Frais en dinars ; vide = grille de livraison (ou à confirmer si la wilaya n'a pas de tarif). */
  fee: z.string().trim().refine((v) => v === "" || /^\d{1,6}$/.test(v), "Frais : un montant en dinars, sans virgule."),
  source: z.enum(Object.keys(MANUAL_SOURCES) as [keyof typeof MANUAL_SOURCES, ...(keyof typeof MANUAL_SOURCES)[]], { message: "Indiquez d'où vient la commande." }),
  confirmed: z.boolean(),
});
export type ManualOrderInput = z.input<typeof manualOrderSchema>;

export type ManualOrderResult = { ok: true; number: string } | { ok: false; error: string };

/**
 * Enregistre une commande reçue hors du site (WhatsApp, Instagram, téléphone…) :
 * mêmes prix et tarifs que le site, paiement à la livraison, ligne dans la
 * Google Sheet et, si elle est déjà confirmée, retrait du stock.
 */
export async function createManualOrder(raw: ManualOrderInput, actor: string): Promise<ManualOrderResult> {
  const p = manualOrderSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Saisie invalide." };
  const input = p.data;
  const options = await checkoutOptions();
  if (!options) return { ok: false, error: "Vente fermée : le kit n'a pas de prix ou aucun mode de livraison n'est actif." };
  if (!options.delivery.includes(input.delivery)) return { ok: false, error: "Mode de livraison indisponible." };
  const extras = input.options.filter((o) => o.quantity > 0).map((o) => ({ a: options.accessories.find((a) => a.slug === o.slug), quantity: o.quantity }));
  if (extras.some((e) => !e.a)) return { ok: false, error: "Option indisponible." };
  const quote = deliveryFee(options.rates, input.delivery, input.wilaya);
  const feeMinor = input.fee !== "" ? Number(input.fee) * 100 : quote === NOT_SERVED ? null : quote;
  const lines = [{ productId: options.product.id, quantity: input.quantity, unitPriceMinor: options.price.amountMinor }, ...extras.map((e) => ({ productId: e.a!.id, quantity: e.quantity, unitPriceMinor: e.a!.price.amountMinor }))];
  const totals = orderTotals(lines, 0, feeMinor);
  const [delivery, cod] = await Promise.all([
    db().deliveryMethod.findUniqueOrThrow({ where: { marketId_code: { marketId: options.marketId, code: input.delivery } } }),
    db().paymentMethod.findUnique({ where: { code: "cod" } }),
  ]);
  if (!cod) return { ok: false, error: "Le paiement à la livraison n'est pas configuré." };

  const order = await db().$transaction(async (tx) => {
    const customer = await tx.customer.create({ data: { fullName: input.fullName, phone: input.phone, locale: "fr" } });
    for (let attempt = 0; ; attempt++) {
      const number = orderNumber();
      if (attempt < 5 && (await tx.order.findUnique({ where: { number }, select: { id: true } }))) continue;
      return tx.order.create({
        data: {
          number,
          customerId: customer.id,
          marketId: options.marketId,
          deliveryMethodId: delivery.id,
          currency: options.price.currency,
          deliveryFeeMinor: feeMinor,
          totalMinor: totals.totalMinor,
          source: input.source,
          shippingAddress: { recipient: { fullName: input.fullName, phone: input.phone }, wilaya: input.wilaya, commune: input.commune, note: input.note, gift: null },
          items: { create: lines },
          payments: { create: { paymentMethodId: cod.id, amountMinor: totals.totalMinor, currency: options.price.currency } },
        },
      });
    }
  });

  const sheet = await sendOrderToSheet(
    orderRow({
      number: order.number,
      createdAt: order.createdAt.toISOString(),
      fullName: input.fullName,
      phone: input.phone,
      wilayaCode: input.wilaya,
      commune: input.commune,
      delivery: input.delivery,
      payment: "cod",
      quantity: input.quantity,
      options: extras.map((e) => (e.quantity > 1 ? `${e.a!.names.fr} ×${e.quantity}` : e.a!.names.fr)).join(" ; "),
      promo: "",
      discount: 0,
      deliveryFee: feeMinor === null ? null : feeMinor / 100,
      total: totals.totalMinor / 100,
      currency: order.currency,
      note: input.note ? `[${MANUAL_SOURCES[input.source]}] ${input.note}` : `[${MANUAL_SOURCES[input.source]}]`,
      locale: "fr",
      gift: "non",
      buyerName: "",
      buyerPhone: "",
      buyerEmail: "",
      giftMessage: "",
    }),
  );
  await db().auditLog.create({ data: { actor, action: "order.created", target: order.number, meta: { totalMinor: totals.totalMinor, payment: "cod", sheet, source: input.source } } });
  if (input.confirmed) await changeOrderStatus(order.number, "CONFIRMED", actor);
  return { ok: true, number: order.number };
}
