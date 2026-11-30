"use server";

import { commerce } from "@/config/commerce";
import { clientFingerprint } from "@/lib/clientIp";
import { db } from "@/lib/db";
import { leadFromDraft, type LeadDraft } from "@/lib/leads";

/**
 * Commande en cours de saisie : garde le numéro dès qu'il est valide, pour
 * relancer le client sur WhatsApp s'il n'envoie pas le formulaire.
 * Silencieux : une erreur ici ne doit jamais gêner le client.
 */
export async function saveLeadAction(draft: LeadDraft & { website?: string }): Promise<void> {
  try {
    if (String(draft?.website ?? "").trim()) return; // champ piège rempli : robot
    const lead = leadFromDraft(draft ?? {});
    if (!lead) return;
    const existing = await db().checkoutLead.findUnique({ where: { token: lead.token }, select: { status: true } });
    if (existing) {
      // Une fiche déjà transformée en commande ou écartée n'est plus modifiée.
      if (existing.status === "ORDERED" || existing.status === "DISMISSED") return;
      const { token, ...data } = lead;
      await db().checkoutLead.update({ where: { token }, data });
      return;
    }
    const fingerprint = await clientFingerprint();
    const since = new Date(Date.now() - 3_600_000);
    const recent = await db().checkoutLead.count({ where: { fingerprint, createdAt: { gte: since } } });
    if (recent >= commerce.leads.maxPerDevicePerHour) return;
    await db().checkoutLead.create({ data: { ...lead, fingerprint } });
  } catch (e) {
    console.error("[relances] fiche non enregistrée", e instanceof Error ? e.message : e);
  }
}
