import "server-only";
import { wilayaName } from "@/config/wilayas";
import { db } from "@/lib/db";
import { RISK_FR } from "@/lib/admin/risk";
import { riskForOrders } from "@/lib/admin/riskData";
import { notifyAdmins } from "./adminAlerts";

const money = (minor: number, currency: string) => `${new Intl.NumberFormat("fr").format(minor / 100)} ${currency === "DZD" ? "DA" : currency}`;

/** « Nouvelle commande DK-ABC123 » : montant, wilaya, articles et risque, sans nom ni téléphone. */
export async function notifyNewOrder(number: string): Promise<void> {
  try {
    const o = await db().order.findUnique({ where: { number }, include: { customer: true, items: { include: { product: true } } } });
    if (!o) return;
    const risk = (await riskForOrders([o])).get(number);
    const wilaya = (o.shippingAddress as { wilaya?: string }).wilaya ?? "";
    const items = o.items.map((i) => `${i.quantity} × ${(i.product.names as { fr?: string }).fr ?? i.product.slug}`).join(", ");
    await notifyAdmins(
      {
        title: `Nouvelle commande ${o.number}`,
        body: [`${money(o.totalMinor, o.currency)} · ${wilaya} ${wilayaName(wilaya, "fr") ?? ""}`.trim(), items, risk ? RISK_FR[risk.level] : ""].filter(Boolean).join("\n"),
        path: `/admin/commandes/${o.number}`,
        tag: `order-${o.number}`,
      },
      "newOrder",
    );
  } catch (e) {
    console.error("notification de commande non envoyée :", (e as Error).message);
  }
}
