import { Prisma, type PrismaClient } from "../generated/prisma/client";
import { commerce } from "../config/commerce";

const DAY_MS = 86_400_000;

/**
 * Libère la base des instructions de portraits devenues inutiles :
 * - les essais non retenus d'un code déjà utilisé (un autre portrait a été validé) ;
 * - les portraits terminés (dernier fil atteint) depuis plus de
 *   `commerce.finishedPortraitRetentionDays` jours.
 * Seule la séquence (le plus lourd) est effacée : la trace du portrait, le code
 * et les commandes restent. Sans effet sur un portrait encore en cours.
 */
export async function purgePortraits(client: PrismaClient, now = new Date()) {
  const cutoff = new Date(now.getTime() - commerce.finishedPortraitRetentionDays * DAY_MS);
  const cleared = { document: Prisma.DbNull, purgedAt: now };
  const trials = await client.generation.updateMany({
    where: { chosen: false, purgedAt: null, activationCode: { status: "USED" } },
    data: cleared,
  });
  const finished = await client.generation.updateMany({
    where: { chosen: true, purgedAt: null, guideDoneAt: { lte: cutoff } },
    data: cleared,
  });
  if (trials.count + finished.count > 0) {
    await client.auditLog.create({
      data: { actor: "system", action: "portraits.purged", meta: { trials: trials.count, finished: finished.count } },
    });
  }
  return { trials: trials.count, finished: finished.count };
}

/**
 * Efface les commandes non terminées plus anciennes que
 * `commerce.leads.retentionDays` jours (relancées ou non).
 */
export async function purgeLeads(client: PrismaClient, now = new Date()) {
  const cutoff = new Date(now.getTime() - commerce.leads.retentionDays * DAY_MS);
  const { count } = await client.checkoutLead.deleteMany({ where: { createdAt: { lt: cutoff } } });
  if (count > 0) await client.auditLog.create({ data: { actor: "system", action: "leads.purged", meta: { count } } });
  return count;
}

/**
 * Compteurs anti-abus du journal (une ligne par essai : empreinte d'appareil ou
 * code, jamais d'adresse IP) : utiles 15 à 60 minutes, effacés après 30 jours.
 * Les opérations de l'admin et les échecs de connexion par identifiant restent.
 */
export const ANTI_ABUSE_ACTIONS = ["admin.login_device", "order.device", "order.track.miss", "promo.check.miss", "code.failed", "portrait.frame"];
export const ANTI_ABUSE_RETENTION_DAYS = 30;

export async function purgeAntiAbuseRows(client: PrismaClient, now = new Date()) {
  const cutoff = new Date(now.getTime() - ANTI_ABUSE_RETENTION_DAYS * DAY_MS);
  const { count } = await client.auditLog.deleteMany({ where: { action: { in: ANTI_ABUSE_ACTIONS }, createdAt: { lt: cutoff } } });
  return count;
}
