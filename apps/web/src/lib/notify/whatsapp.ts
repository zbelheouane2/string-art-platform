import "server-only";
import { db } from "@/lib/db";
import { waNumber } from "@/lib/admin/orderConfirmation";
import { changeOrderStatus } from "@/lib/admin/orderStatus";
import { formatPrice } from "@/lib/price";
import { getSetting } from "@/lib/settings";
import { GRAPH_BASE, laterStatus, templateLanguage, templateMessage, whatsappReady, type WaEvent, type WaKind } from "./whatsappCloud";

type Result = { ok: true } | { ok: false; error: string };

const firstName = (full: string) => full.trim().split(/\s+/)[0] ?? "";

/** Appel à l'API Graph de Meta. Le corps des erreurs n'est jamais journalisé. */
async function graph(path: string, method: string, token: string, body?: unknown): Promise<{ ok: boolean; status: number; json: Record<string, unknown> }> {
  const res = await fetch(`${GRAPH_BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  let json: Record<string, unknown> = {};
  try {
    json = (await res.json()) as Record<string, unknown>;
  } catch {
    /* réponse vide */
  }
  return { ok: res.ok, status: res.status, json };
}

function graphError(r: { status: number; json: Record<string, unknown> }): string {
  const e = r.json.error as { message?: string; code?: number } | undefined;
  if (r.status === 401 || e?.code === 190) return "Meta refuse le jeton d'accès : il a peut-être expiré. Créez un jeton permanent (utilisateur système).";
  if (e?.code === 132001) return "Modèle de message introuvable ou pas encore approuvé dans cette langue.";
  if (e?.code === 131026 || e?.code === 131030) return "Ce numéro ne peut pas recevoir de message WhatsApp.";
  return `Meta a répondu ${r.status}${e?.message ? ` : ${String(e.message).slice(0, 160)}` : ""}.`;
}

/** Vérifie le jeton et l'identifiant du numéro (bouton « Tester »). */
export async function testWhatsapp(): Promise<Result> {
  const s = await getSetting("whatsapp");
  if (!s.accessToken || !s.phoneNumberId) return { ok: false, error: "Renseignez le jeton d'accès et l'identifiant du numéro." };
  try {
    const r = await graph(`/${s.apiVersion}/${s.phoneNumberId}?fields=display_phone_number,verified_name`, "GET", s.accessToken);
    return r.ok ? { ok: true } : { ok: false, error: graphError(r) };
  } catch {
    return { ok: false, error: "Meta ne répond pas (réseau ou délai dépassé)." };
  }
}

/**
 * Envoie le message de confirmation ou de suivi d'une commande avec le modèle
 * approuvé, puis le garde en base pour relier la réponse du client.
 */
export async function sendOrderWhatsapp(number: string, kind: WaKind, actor: string): Promise<Result> {
  const s = await getSetting("whatsapp");
  if (!whatsappReady(s, kind)) return { ok: false, error: `WhatsApp Business n'est pas prêt pour ce message (Réglages > WhatsApp Business : compte actif et nom du modèle « ${kind === "confirmation" ? "confirmation" : "suivi"} »).` };
  const o = await db().order.findUnique({ where: { number }, include: { customer: true, deliveryMethod: true } });
  if (!o) return { ok: false, error: "Commande introuvable." };
  const a = o.shippingAddress as { recipient?: { fullName?: string; phone?: string }; gift?: unknown; erased?: boolean };
  // Même personne que la confirmation manuelle : l'acheteur pour un cadeau, sinon le destinataire.
  const contact = a.gift ? { fullName: o.customer.fullName, phone: o.customer.phone ?? "" } : { fullName: a.recipient?.fullName ?? "", phone: a.recipient?.phone ?? "" };
  const to = waNumber(contact.phone);
  if (!to) return { ok: false, error: "Numéro WhatsApp invalide pour cette commande." };
  let params: string[];
  if (kind === "confirmation") {
    params = [firstName(contact.fullName), o.number, formatPrice({ amountMinor: o.totalMinor, currency: o.currency }, o.customer.locale)];
  } else {
    if (!o.trackingNumber) return { ok: false, error: "Enregistrez d'abord le numéro de colis." };
    const carrier = o.deliveryMethod ? await db().carrier.findUnique({ where: { code: o.deliveryMethod.provider } }) : null;
    params = [firstName(contact.fullName), o.number, carrier?.name ?? "", o.trackingNumber];
  }
  const body = templateMessage({ to, template: s.templates[kind], language: templateLanguage(s, o.customer.locale), kind, params, orderNumber: o.number });
  try {
    const r = await graph(`/${s.apiVersion}/${s.phoneNumberId}/messages`, "POST", s.accessToken, body);
    if (!r.ok) {
      console.error(`[whatsapp] message ${kind} non envoyé pour ${number} : HTTP ${r.status}`);
      return { ok: false, error: graphError(r) };
    }
    const wamid = String((r.json.messages as { id?: string }[] | undefined)?.[0]?.id ?? "");
    if (wamid) await db().whatsAppMessage.create({ data: { wamid: wamid.slice(0, 200), orderId: o.id, kind, actor } });
    await db().auditLog.create({ data: { actor, action: "order.whatsapp_sent", target: number, meta: { kind } } });
    return { ok: true };
  } catch {
    console.error(`[whatsapp] Meta injoignable pour ${number}`);
    return { ok: false, error: "Meta ne répond pas (réseau ou délai dépassé)." };
  }
}

/** Envoi automatique après une nouvelle commande ou un passage en « Expédiée », si activé et pas déjà fait. */
export async function autoWhatsapp(number: string, kind: WaKind): Promise<void> {
  try {
    const s = await getSetting("whatsapp");
    if (!whatsappReady(s, kind) || !(kind === "confirmation" ? s.autoConfirmation : s.autoTracking)) return;
    const o = await db().order.findUnique({ where: { number }, select: { status: true, trackingNumber: true } });
    if (!o || o.status !== (kind === "confirmation" ? "PENDING" : "SHIPPED") || (kind === "tracking" && !o.trackingNumber)) return;
    const already = await db().whatsAppMessage.count({ where: { kind, order: { number } } });
    if (already) return;
    await sendOrderWhatsapp(number, kind, "system");
  } catch (e) {
    console.error(`[whatsapp] envoi automatique impossible pour ${number}`, e instanceof Error ? e.name : "");
  }
}

/**
 * Traite les notifications du webhook : états de remise, et réponses.
 * « Oui » sur une commande à confirmer la confirme ; « Annuler » ou un texte
 * libre devient une note interne pour l'équipe (l'annulation reste manuelle).
 */
export async function handleWhatsappEvents(events: WaEvent[]): Promise<void> {
  for (const ev of events) {
    if (ev.type === "status") {
      const m = await db().whatsAppMessage.findUnique({ where: { wamid: ev.wamid } });
      if (m && laterStatus(m.status, ev.status)) await db().whatsAppMessage.update({ where: { id: m.id }, data: { status: ev.status } });
      continue;
    }
    const msg = ev.contextWamid ? await db().whatsAppMessage.findUnique({ where: { wamid: ev.contextWamid }, include: { order: { select: { id: true, number: true, status: true } } } }) : null;
    const order = ev.orderNumber ? await db().order.findUnique({ where: { number: ev.orderNumber }, select: { id: true, number: true, status: true } }) : (msg?.order ?? null);
    if (!order) continue; // réponse hors d'une conversation de commande : ignorée
    // Un bouton porte le n° de commande ; on vérifie qu'un message lui a bien été envoyé.
    if (ev.orderNumber && !(await db().whatsAppMessage.count({ where: { orderId: order.id } }))) continue;
    const reply = ev.action === "text" ? ev.text.slice(0, 500) : ev.action;
    if (msg) await db().whatsAppMessage.update({ where: { id: msg.id }, data: { reply } });
    else await db().whatsAppMessage.updateMany({ where: { orderId: order.id, kind: "confirmation", reply: null }, data: { reply } });
    await db().auditLog.create({ data: { actor: "whatsapp", action: "order.whatsapp_reply", target: order.number, meta: { action: ev.action } } });
    const confirmable = ev.action === "confirm" && order.status === "PENDING" && (ev.orderNumber !== null || msg?.kind === "confirmation");
    if (confirmable) {
      await changeOrderStatus(order.number, "CONFIRMED", "whatsapp");
      continue;
    }
    const body = ev.action === "cancel" ? "Le client a répondu « Annuler » sur WhatsApp : à rappeler avant d'annuler." : ev.action === "confirm" ? `Le client a répondu « ${ev.text || "Oui"} » sur WhatsApp.` : `Réponse WhatsApp du client : « ${ev.text.slice(0, 900)} »`;
    await db().orderNote.create({ data: { orderId: order.id, author: "whatsapp", body } });
  }
}
