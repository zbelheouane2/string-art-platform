import type { Prisma, PrismaClient } from "../../generated/prisma/client";

/**
 * Effacement des données d'un client à sa demande (loi algérienne 18-07,
 * droit à l'effacement). Les commandes ne sont pas supprimées : on efface tout
 * ce qui permet de reconnaître la personne (nom, téléphone, e-mail, commune,
 * note, message cadeau, numéro de colis) et on garde le reste (numéro de
 * commande, articles, montants, wilaya, état), pour que la comptabilité et les
 * statistiques restent justes.
 *
 * Sont aussi supprimés : les commandes non terminées (relances) du même
 * numéro et les avis laissés sur ces commandes.
 */

/** Nom affiché à la place du client une fois ses données effacées. */
export const ERASED_NAME = "Client effacé";

/** Mot à taper pour confirmer : protège d'un clic par erreur. */
export const ERASE_CONFIRM_WORD = "EFFACER";

/** États où le colis n'est pas encore arrivé : l'adresse et le téléphone servent encore. */
export const ERASE_BLOCKING_STATUSES = ["PENDING", "CONFIRMED", "SHIPPED"] as const;

type Address = {
  recipient?: { fullName?: string; phone?: string };
  wilaya?: string;
  commune?: string;
  note?: string;
  gift?: { buyerEmail?: string | null; message?: string } | null;
  erasedAt?: string;
};

/** Adresse figée de la commande, sans rien qui identifie la personne. On garde la wilaya (statistiques). */
export function anonymizedAddress(address: unknown, now: Date): Prisma.InputJsonObject {
  const a = (address ?? {}) as Address;
  return {
    recipient: { fullName: ERASED_NAME, phone: "" },
    wilaya: typeof a.wilaya === "string" ? a.wilaya : "",
    commune: "",
    note: "",
    gift: a.gift ? { buyerEmail: null, message: "" } : null,
    erasedAt: now.toISOString(),
  };
}

export function isErasedAddress(address: unknown): boolean {
  return typeof (address as Address | null)?.erasedAt === "string";
}

/** Téléphones liés à une commande : celui du client (l'acheteur pour un cadeau) et celui du destinataire. */
export function orderPhones(order: { customerPhone: string | null; shippingAddress: unknown }): string[] {
  const recipient = (order.shippingAddress as Address | null)?.recipient?.phone ?? "";
  return [...new Set([order.customerPhone ?? "", recipient].map((p) => p.trim()).filter((p) => p.length >= 6))];
}

export type EraseResult =
  | { ok: true; orders: string[]; leads: number; reviews: number }
  | { ok: false; reason: "notFound" | "alreadyErased" }
  | { ok: false; reason: "inProgress"; orders: string[] };

/**
 * Efface les données du client de la commande `number`, et de toutes ses autres
 * commandes (même téléphone, comme la page Clients). Refusé tant qu'une de ces
 * commandes est en attente, confirmée ou expédiée : il faut d'abord l'annuler
 * ou attendre la livraison.
 */
export async function eraseCustomerData(client: PrismaClient, number: string, now = new Date()): Promise<EraseResult> {
  const start = await client.order.findUnique({ where: { number }, select: { shippingAddress: true, customer: { select: { phone: true } } } });
  if (!start) return { ok: false, reason: "notFound" };
  if (isErasedAddress(start.shippingAddress)) return { ok: false, reason: "alreadyErased" };
  const phones = orderPhones({ customerPhone: start.customer.phone, shippingAddress: start.shippingAddress });

  return client.$transaction(async (tx) => {
    const orders = await tx.order.findMany({
      where: {
        OR: [
          { number },
          ...phones.flatMap((p) => [{ customer: { phone: p } }, { shippingAddress: { path: ["recipient", "phone"], equals: p } }]),
        ],
      },
      select: { id: true, number: true, status: true, customerId: true, shippingAddress: true },
      orderBy: { createdAt: "asc" },
    });
    const busy = orders.filter((o) => (ERASE_BLOCKING_STATUSES as readonly string[]).includes(o.status) && !isErasedAddress(o.shippingAddress));
    if (busy.length > 0) return { ok: false as const, reason: "inProgress" as const, orders: busy.map((o) => o.number) };

    for (const o of orders) {
      await tx.order.update({ where: { id: o.id }, data: { shippingAddress: anonymizedAddress(o.shippingAddress, now), trackingNumber: null } });
    }
    await tx.customer.updateMany({
      where: { id: { in: [...new Set(orders.map((o) => o.customerId))] } },
      data: { fullName: ERASED_NAME, phone: null, email: null },
    });
    const numbers = orders.map((o) => o.number);
    const leads = phones.length ? await tx.checkoutLead.deleteMany({ where: { OR: [{ phone: { in: phones } }, { orderNumber: { in: numbers } }] } }) : await tx.checkoutLead.deleteMany({ where: { orderNumber: { in: numbers } } });
    const reviews = await tx.customerReview.deleteMany({ where: { orderNumber: { in: numbers } } });
    // Notes internes (elles peuvent citer le client) et numéros sur liste noire : effacés aussi.
    await tx.orderNote.deleteMany({ where: { orderId: { in: orders.map((o) => o.id) } } });
    await tx.whatsAppMessage.deleteMany({ where: { orderId: { in: orders.map((o) => o.id) } } });
    if (phones.length) await tx.blockedPhone.deleteMany({ where: { phone: { in: phones } } });
    return { ok: true as const, orders: numbers, leads: leads.count, reviews: reviews.count };
  });
}
