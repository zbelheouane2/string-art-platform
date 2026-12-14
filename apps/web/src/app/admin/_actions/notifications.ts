"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin/auth";
import { can } from "@/lib/admin/permissions";
import { audit, go, str } from "@/lib/admin/actionHelpers";
import { db } from "@/lib/db";
import { sendPushToAll, sendTelegram, TELEGRAM_CHAT_RE, TELEGRAM_TOKEN_RE } from "@/lib/notify/adminAlerts";
import { getSetting, saveSetting } from "@/lib/settings";

const PAGE = "/admin/notifications";

const subSchema = z.object({
  endpoint: z.string().url().max(1000).startsWith("https://"),
  p256dh: z.string().min(20).max(200),
  auth: z.string().min(8).max(100),
  label: z.string().max(120),
});

/** Abonne l'appareil du membre connecté (appelé par le bouton « Activer »). */
export async function savePushSubscriptionAction(input: z.input<typeof subSchema>): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await requireAdmin("orders");
  const p = subSchema.safeParse(input);
  if (!p.success) return { ok: false, error: "Abonnement refusé par le serveur." };
  const label = deviceLabel(p.data.label);
  await db().pushSubscription.upsert({
    where: { endpoint: p.data.endpoint },
    update: { p256dh: p.data.p256dh, auth: p.data.auth, adminUid: me.uid, label },
    create: { endpoint: p.data.endpoint, p256dh: p.data.p256dh, auth: p.data.auth, adminUid: me.uid, label },
  });
  await audit(me.actor, "notifications.device_on", label);
  revalidatePath(PAGE);
  return { ok: true };
}

export async function removePushSubscriptionAction(endpoint: string): Promise<void> {
  const me = await requireAdmin("orders");
  const done = await db().pushSubscription.deleteMany({ where: { endpoint: String(endpoint).slice(0, 1000), ...(can(me.role, "settings") ? {} : { adminUid: me.uid }) } });
  if (done.count) await audit(me.actor, "notifications.device_off", "appareil");
  revalidatePath(PAGE);
}

/** Retire un appareil de la liste (le sien, ou n'importe lequel pour l'administrateur). */
export async function removeDeviceAction(form: FormData): Promise<void> {
  const me = await requireAdmin("orders");
  const id = str(form, "id", 40);
  const done = await db().pushSubscription.deleteMany({ where: { id, ...(can(me.role, "settings") ? {} : { adminUid: me.uid }) } });
  if (done.count === 0) go(PAGE, { erreur: "Appareil introuvable." });
  await audit(me.actor, "notifications.device_off", "appareil");
  go(PAGE, { ok: "Appareil retiré : il ne recevra plus de notifications." });
}

export async function testPushAction(): Promise<void> {
  const me = await requireAdmin("orders");
  const n = await sendPushToAll({ title: "Test Deekra admin", body: `Notification d'essai envoyée par ${me.name}.`, path: PAGE, tag: "test" });
  go(PAGE, n > 0 ? { ok: `Notification d'essai envoyée à ${n} appareil(s).` } : { erreur: "Aucun appareil n'a reçu la notification. Activez-les d'abord sur cet appareil." });
}

export async function saveTelegramAction(form: FormData): Promise<void> {
  const me = await requireAdmin("settings");
  const cur = await getSetting("notifications");
  const tokenInput = str(form, "telegramToken", 100);
  // Champ laissé vide : on garde le jeton enregistré (il n'est jamais réaffiché en entier).
  const token = tokenInput || cur.telegramToken;
  const chatId = str(form, "telegramChatId", 40);
  const enabled = form.get("telegramEnabled") === "on";
  if (token && !TELEGRAM_TOKEN_RE.test(token)) go(PAGE, { erreur: "Jeton Telegram invalide : il ressemble à 123456789:AAH…, copié depuis @BotFather." });
  if (chatId && !TELEGRAM_CHAT_RE.test(chatId)) go(PAGE, { erreur: "Identifiant de discussion invalide : uniquement des chiffres (éventuellement précédés de -)." });
  if (enabled && (!token || !chatId)) go(PAGE, { erreur: "Renseignez le jeton et l'identifiant avant d'activer Telegram." });
  const events = { newOrder: form.get("evNewOrder") === "on", alerts: form.get("evAlerts") === "on" };
  const changed = token !== cur.telegramToken || chatId !== cur.telegramChatId;
  await saveSetting("notifications", { ...cur, telegramToken: token, telegramChatId: chatId, telegramEnabled: enabled, events, ...(changed ? { lastTelegramTestOk: null } : {}) }, me.actor);
  await audit(me.actor, "settings.notifications", "notifications", { telegramEnabled: enabled, tokenChanged: token !== cur.telegramToken, events });
  go(PAGE, { ok: "Réglages des notifications enregistrés." });
}

export async function testTelegramAction(): Promise<void> {
  const me = await requireAdmin("settings");
  const cur = await getSetting("notifications");
  const ok = await sendTelegram(cur, "Test Deekra admin : les notifications Telegram fonctionnent.");
  await saveSetting("notifications", { ...cur, lastTelegramTestOk: ok }, me.actor);
  await audit(me.actor, "settings.notifications_test", "telegram", { ok });
  go(PAGE, ok ? { ok: "Message d'essai envoyé sur Telegram." } : { erreur: "Telegram n'a pas accepté le message : vérifiez le jeton, l'identifiant, et que vous avez bien écrit /start à votre bot." });
}

/** « Chrome sur Android », « Safari sur iPhone »… à partir de l'agent du navigateur (rien de plus n'est gardé). */
function deviceLabel(ua: string): string {
  const os = /iPhone|iPad/.test(ua) ? "iPhone" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "appareil";
  const nav = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "navigateur";
  return `${nav} sur ${os}`;
}
