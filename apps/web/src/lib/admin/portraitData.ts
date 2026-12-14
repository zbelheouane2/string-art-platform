import "server-only";
import { db } from "@/lib/db";
import type { PortraitState } from "./portraitFollowUp";

/** État des codes (et de leur portrait choisi) : le nombre de fils est lu dans le document sans le charger en entier. */
export async function portraitStates(where: { orderIds?: string[]; codes?: string[]; since?: Date }): Promise<(PortraitState & { orderNumber: string | null; status: string })[]> {
  const codes = await db().activationCode.findMany({
    where: {
      ...(where.orderIds ? { orderItem: { orderId: { in: where.orderIds } } } : {}),
      ...(where.codes ? { code: { in: where.codes } } : {}),
      ...(where.since ? { redeemedAt: { gte: where.since } } : {}),
    },
    orderBy: { redeemedAt: "desc" },
    take: 200,
    select: {
      code: true,
      status: true,
      redeemedAt: true,
      orderItem: { select: { order: { select: { number: true } } } },
      generations: { where: { chosen: true }, select: { id: true, guideStep: true, guideDoneAt: true }, take: 1 },
    },
  });
  const ids = codes.flatMap((c) => c.generations.map((g) => g.id));
  const lines = ids.length
    ? await db().$queryRaw<{ id: string; lines: number | null }[]>`SELECT id, (document->'summary'->>'lines')::int AS lines FROM "Generation" WHERE id = ANY(${ids})`
    : [];
  return codes.map((c) => {
    const g = c.generations[0];
    return {
      code: c.code,
      status: c.status,
      redeemedAt: c.redeemedAt,
      orderNumber: c.orderItem?.order.number ?? null,
      chosen: g ? { guideStep: g.guideStep, guideDoneAt: g.guideDoneAt, lines: lines.find((l) => l.id === g.id)?.lines ?? null } : null,
    };
  });
}
