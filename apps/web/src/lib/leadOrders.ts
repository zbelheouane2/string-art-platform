import "server-only";
import { commerce } from "@/config/commerce";
import { db } from "./db";

/**
 * Fiches à relancer : pas encore contactées, sans modification depuis
 * `commerce.leads.quietMinutes` (le client a vraisemblablement abandonné).
 */
export function leadsToFollowUp(now = Date.now()) {
  return { status: "NEW" as const, updatedAt: { lt: new Date(now - commerce.leads.quietMinutes * 60_000) } };
}

/**
 * Commande envoyée : la fiche du même onglet et celles du même numéro (encore
 * à relancer ou déjà relancées) passent en « devenue commande ».
 */
export async function markLeadsOrdered(orderNumber: string, token: string, phones: string[]): Promise<void> {
  try {
    await db().checkoutLead.updateMany({
      where: {
        status: { in: ["NEW", "CONTACTED"] },
        OR: [...(token ? [{ token }] : []), { phone: { in: phones.filter(Boolean) } }],
      },
      data: { status: "ORDERED", orderNumber },
    });
  } catch (e) {
    console.error("[relances] fiche non mise à jour", e instanceof Error ? e.message : e);
  }
}
