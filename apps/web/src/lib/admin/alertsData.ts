import "server-only";
import { commerce } from "@/config/commerce";
import { db } from "@/lib/db";
import { notifyAdmins } from "@/lib/notify/adminAlerts";
import { getSetting, saveSetting } from "@/lib/settings";
import { alertsToSend, detectAlerts, type AdminAlertItem } from "./alerts";

/** Alertes du moment (tableau de bord et envoi périodique). */
export async function currentAlerts(now = new Date()): Promise<AdminAlertItem[]> {
  const day = 86_400_000;
  const [products, promos, last24, prev14, sheet, missing, pendingOld] = await Promise.all([
    db().product.findMany({ where: { active: true, stockQuantity: { not: null } }, select: { slug: true, names: true, stockQuantity: true, soldOut: true } }),
    db().promoCode.findMany({ where: { active: true, maxUses: { not: null }, OR: [{ endsAt: null }, { endsAt: { gt: now } }] }, select: { code: true, uses: true, maxUses: true } }),
    db().order.count({ where: { source: "site", createdAt: { gte: new Date(now.getTime() - day) } } }),
    db().order.count({ where: { source: "site", createdAt: { gte: new Date(now.getTime() - 15 * day), lt: new Date(now.getTime() - day) } } }),
    getSetting("googleSheet"),
    db().order.count({ where: { sheetSentAt: null, createdAt: { lt: new Date(now.getTime() - 15 * 60_000), gte: new Date(now.getTime() - 7 * day) } } }),
    db().order.count({ where: { status: "PENDING", createdAt: { lt: new Date(now.getTime() - commerce.alerts.pendingHours * 3_600_000) } } }),
  ]);
  return detectAlerts(
    {
      stock: products.map((p) => ({ slug: p.slug, name: (p.names as { fr?: string }).fr ?? p.slug, quantity: p.stockQuantity ?? 0, soldOut: p.soldOut })),
      promos: promos.map((p) => ({ code: p.code, uses: p.uses, maxUses: p.maxUses! })),
      ordersLast24h: last24,
      dailyAverage14d: prev14 / 14,
      sheetMissing: sheet.enabled && sheet.url ? missing : 0,
      pendingOld,
    },
    commerce.alerts,
  );
}

/** Envoie les alertes nouvelles (téléphones, Telegram) et retient leur date d'envoi. */
export async function sendDueAlerts(now = new Date()): Promise<number> {
  const alerts = await currentAlerts(now);
  const state = await getSetting("alertState");
  const due = alertsToSend(alerts, state.sent, now, commerce.alerts.repeatHours);
  for (const a of due) await notifyAdmins({ title: a.title, body: a.body, path: a.path, tag: a.key.split(":")[0] }, "alerts");
  // On ne garde que les alertes encore d'actualité : une alerte réglée puis revenue est renvoyée.
  const keep = Object.fromEntries(alerts.map((a) => [a.key, due.includes(a) ? now.toISOString() : (state.sent[a.key] ?? now.toISOString())]));
  await saveSetting("alertState", { sent: keep }, "system");
  return due.length;
}
