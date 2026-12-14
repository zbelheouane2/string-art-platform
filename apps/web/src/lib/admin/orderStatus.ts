import "server-only";
import { db } from "@/lib/db";
import { syncOrderStatusToSheet } from "@/lib/notify/orderSheet";
import { decrementStock, restoreStock } from "./stock";

export const ORDER_STATUSES = ["PENDING", "CONFIRMED", "SHIPPED", "DELIVERED", "CANCELLED", "RETURNED"] as const;
export type OrderStatusCode = (typeof ORDER_STATUSES)[number];

/**
 * Change l'état d'une commande : stock (retiré à la confirmation, remis si une
 * commande confirmée est annulée), journal et colonne « Statut » de la Google Sheet.
 * Partagé par le changement à l'unité et les actions groupées.
 */
export async function changeOrderStatus(number: string, status: OrderStatusCode, actor: string): Promise<"ok" | "same" | "notFound"> {
  const before = await db().order.findUnique({ where: { number }, select: { status: true } });
  if (!before) return "notFound";
  if (before.status === status) return "same";
  await db().order.update({ where: { number }, data: { status } });
  if (before.status === "PENDING" && status === "CONFIRMED") await decrementStock(db(), number);
  if (before.status === "CONFIRMED" && status === "CANCELLED") await restoreStock(db(), number);
  await db().auditLog.create({ data: { actor, action: "order.status", target: number, meta: { status, from: before.status } } });
  await syncOrderStatusToSheet(number, status);
  // Colis parti : message de suivi WhatsApp Business automatique, si activé (sans retarder l'action).
  if (status === "SHIPPED") void import("@/lib/notify/whatsapp").then((m) => m.autoWhatsapp(number, "tracking")).catch(() => undefined);
  return "ok";
}
