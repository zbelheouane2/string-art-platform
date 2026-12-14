import "server-only";
import { db } from "@/lib/db";
import { assessRisk, type PhoneHistory, type Risk } from "./risk";

/** Ce qu'il faut d'une commande pour calculer son risque. */
export interface RiskOrder {
  id: string;
  number: string;
  createdAt: Date;
  shippingAddress: unknown;
  customer: { fullName: string; phone: string | null };
  items: { quantity: number; product: { kind: string } }[];
}

type Address = { recipient?: { fullName?: string; phone?: string }; gift?: unknown };

const OPEN = new Set(["PENDING", "CONFIRMED", "SHIPPED"]);
const RECENT_MS = 3 * 24 * 3600_000;

/** Numéros d'une commande : acheteur et destinataire (identiques hors cadeau). */
export function orderPhones(o: Pick<RiskOrder, "shippingAddress" | "customer">): string[] {
  const a = (o.shippingAddress ?? {}) as Address;
  return [...new Set([o.customer.phone ?? "", a.recipient?.phone ?? ""].filter((p) => p.length >= 8))];
}

/**
 * Risque de chaque commande (clé : numéro de commande), en deux requêtes :
 * l'historique de tous les numéros concernés, puis la liste noire.
 */
export async function riskForOrders(orders: RiskOrder[]): Promise<Map<string, Risk>> {
  const out = new Map<string, Risk>();
  if (orders.length === 0) return out;
  const phones = [...new Set(orders.flatMap(orderPhones))];
  const [related, blocked] = await Promise.all([
    phones.length
      ? db().order.findMany({
          where: {
            OR: [{ customer: { phone: { in: phones } } }, ...phones.map((p) => ({ shippingAddress: { path: ["recipient", "phone"], equals: p } }))],
          },
          select: { id: true, status: true, createdAt: true, shippingAddress: true, customer: { select: { phone: true } } },
        })
      : [],
    phones.length ? db().blockedPhone.findMany({ where: { phone: { in: phones } }, select: { phone: true } }) : [],
  ]);
  const blockedSet = new Set(blocked.map((b) => b.phone));
  for (const o of orders) {
    const mine = orderPhones(o);
    const others = related.filter((r) => r.id !== o.id && orderPhones({ shippingAddress: r.shippingAddress, customer: { fullName: "", phone: r.customer.phone } }).some((p) => mine.includes(p)));
    const history: PhoneHistory = {
      delivered: others.filter((r) => r.status === "DELIVERED").length,
      returned: others.filter((r) => r.status === "RETURNED").length,
      cancelled: others.filter((r) => r.status === "CANCELLED").length,
      openRecent: others.filter((r) => OPEN.has(r.status) && Math.abs(r.createdAt.getTime() - o.createdAt.getTime()) < RECENT_MS).length,
    };
    const a = (o.shippingAddress ?? {}) as Address;
    out.set(
      o.number,
      assessRisk({
        name: a.gift ? o.customer.fullName : (a.recipient?.fullName ?? o.customer.fullName),
        phone: mine[0] ?? "",
        history,
        blocked: mine.some((p) => blockedSet.has(p)),
        kits: o.items.filter((i) => i.product.kind === "KIT").reduce((s, i) => s + i.quantity, 0),
      }),
    );
  }
  return out;
}

export async function riskForOrder(number: string): Promise<Risk | null> {
  const o = await db().order.findUnique({ where: { number }, include: { customer: true, items: { include: { product: true } } } });
  if (!o) return null;
  return (await riskForOrders([o])).get(number) ?? null;
}
