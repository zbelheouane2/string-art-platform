import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { brand } from "@/config/brand";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { buildMessages, runAssistant, systemPrompt, type AssistantClient, type AssistantResult, type AssistantTurn, type ToolName } from "./assistantCore";

const DAY = 86_400_000;
const since = (days: number) => new Date(Date.now() - days * DAY);
const productName = (names: unknown, slug: string) => (names as { fr?: string } | null)?.fr ?? slug;

/** Exécution des outils : uniquement des agrégats, jamais de donnée personnelle. */
export async function runAssistantTool(name: ToolName, input: Record<string, unknown>): Promise<unknown> {
  const d = Number(input.days ?? 30);
  switch (name) {
    case "sales_summary": {
      const orders = await db().order.findMany({ where: { createdAt: { gte: since(d) } }, select: { status: true, totalMinor: true, source: true } });
      const byStatus: Record<string, number> = {};
      const bySource: Record<string, number> = {};
      let revenue = 0;
      let kept = 0;
      for (const o of orders) {
        byStatus[o.status] = (byStatus[o.status] ?? 0) + 1;
        bySource[o.source] = (bySource[o.source] ?? 0) + 1;
        if (o.status !== "CANCELLED") {
          revenue += o.totalMinor;
          kept++;
        }
      }
      const delivered = byStatus.DELIVERED ?? 0;
      const returned = byStatus.RETURNED ?? 0;
      return {
        days: d,
        orders: orders.length,
        byStatus,
        bySource,
        revenueMinor: revenue,
        averageBasketMinor: kept ? Math.round(revenue / kept) : 0,
        deliveryRatePercent: delivered + returned ? Math.round((delivered / (delivered + returned)) * 100) : null,
        currency: "DZD",
      };
    }
    case "daily_sales": {
      const rows = await db().$queryRaw<{ day: Date; orders: bigint; revenue: bigint | null }[]>`
        SELECT date_trunc('day', "createdAt") AS day, COUNT(*) AS orders, SUM(CASE WHEN status <> 'CANCELLED' THEN "totalMinor" ELSE 0 END) AS revenue
        FROM "Order" WHERE "createdAt" >= ${since(d)} GROUP BY 1 ORDER BY 1`;
      return rows.map((r) => ({ day: r.day.toISOString().slice(0, 10), orders: Number(r.orders), revenueMinor: Number(r.revenue ?? 0) }));
    }
    case "stock_levels": {
      const [products, sold] = await Promise.all([
        db().product.findMany({ select: { id: true, slug: true, names: true, active: true, soldOut: true, stockQuantity: true, kind: true } }),
        db().orderItem.groupBy({ by: ["productId"], where: { order: { createdAt: { gte: since(30) }, status: { not: "CANCELLED" } } }, _sum: { quantity: true } }),
      ]);
      const soldBy = new Map(sold.map((s) => [s.productId, s._sum.quantity ?? 0]));
      return products.map((p) => ({ article: productName(p.names, p.slug), kind: p.kind, active: p.active, soldOut: p.soldOut, stock: p.stockQuantity, sold30Days: soldBy.get(p.id) ?? 0 }));
    }
    case "orders_by_wilaya": {
      const rows = await db().$queryRaw<{ wilaya: string | null; orders: bigint; delivered: bigint; returned: bigint; cancelled: bigint; revenue: bigint | null }[]>`
        SELECT "shippingAddress"->>'wilaya' AS wilaya, COUNT(*) AS orders,
          COUNT(*) FILTER (WHERE status = 'DELIVERED') AS delivered,
          COUNT(*) FILTER (WHERE status = 'RETURNED') AS returned,
          COUNT(*) FILTER (WHERE status = 'CANCELLED') AS cancelled,
          SUM(CASE WHEN status <> 'CANCELLED' THEN "totalMinor" ELSE 0 END) AS revenue
        FROM "Order" WHERE "createdAt" >= ${since(d)} GROUP BY 1 ORDER BY 2 DESC LIMIT 69`;
      return rows.map((r) => ({ wilaya: r.wilaya ?? "?", orders: Number(r.orders), delivered: Number(r.delivered), returned: Number(r.returned), cancelled: Number(r.cancelled), revenueMinor: Number(r.revenue ?? 0) }));
    }
    case "promo_codes": {
      const codes = await db().promoCode.findMany({ select: { code: true, kind: true, scope: true, value: true, active: true, startsAt: true, endsAt: true, uses: true, maxUses: true }, orderBy: { createdAt: "desc" }, take: 50 });
      return codes.map((c) => ({ ...c, startsAt: c.startsAt?.toISOString().slice(0, 10) ?? null, endsAt: c.endsAt?.toISOString().slice(0, 10) ?? null }));
    }
  }
}

/** Pose une question à l'assistant avec la clé enregistrée dans l'admin. */
export async function askAssistant(history: AssistantTurn[], question: string): Promise<AssistantResult> {
  const s = await getSetting("assistant");
  if (!s.enabled || !s.apiKey) return { ok: false, error: "L'assistant n'est pas activé : ajoutez la clé API ci-dessous." };
  const anthropic = new Anthropic({ apiKey: s.apiKey, timeout: 120_000, maxRetries: 1 });
  const client: AssistantClient = { create: (p) => anthropic.beta.messages.create(p as never) as never };
  try {
    return await runAssistant({
      client,
      system: systemPrompt(brand.name, new Date().toISOString().slice(0, 10), "DZD"),
      messages: buildMessages(history, question),
      effort: s.effort,
      runTool: runAssistantTool,
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return { ok: false, error: "Clé API refusée : vérifiez-la ou créez-en une nouvelle dans la console Anthropic." };
    if (e instanceof Anthropic.RateLimitError) return { ok: false, error: "Trop de questions d'un coup : réessayez dans une minute." };
    if (e instanceof Anthropic.APIError) {
      console.error("[assistant] erreur de l'API", e.status);
      return { ok: false, error: e.status === 400 ? "Requête refusée par l'API (crédit épuisé ou réglage invalide)." : "Le service de l'assistant ne répond pas. Réessayez plus tard." };
    }
    console.error("[assistant] erreur", e instanceof Error ? e.name : "");
    return { ok: false, error: "Le service de l'assistant ne répond pas. Réessayez plus tard." };
  }
}

/** Vérifie la clé (bouton « Tester ») en lisant la fiche du modèle : aucune question envoyée, rien de facturé. */
export async function testAssistantKey(apiKey: string): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const anthropic = new Anthropic({ apiKey, timeout: 30_000, maxRetries: 0 });
    await anthropic.models.retrieve("claude-opus-5-5");
    return { ok: true };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return { ok: false, error: "Clé API refusée." };
    if (e instanceof Anthropic.APIError) return { ok: false, error: `L'API a répondu ${e.status ?? "?"}.` };
    return { ok: false, error: "L'API Anthropic ne répond pas." };
  }
}
