import "server-only";
import webpush from "web-push";
import { db } from "@/lib/db";
import { getSetting, saveSetting, type NotificationSettings } from "@/lib/settings";

/**
 * Notifications envoyées à l'équipe : Telegram (bot du propriétaire) et
 * notifications des téléphones où l'admin est installée (Web Push).
 * Jamais bloquant, jamais de nom ni de téléphone de client dans le message.
 */
export interface AdminAlert {
  title: string;
  body: string;
  /** Page de l'admin ouverte au toucher (chemin commençant par /admin). */
  path: string;
  /** Regroupe les notifications (une nouvelle remplace l'ancienne du même tag). */
  tag?: string;
}

export const TELEGRAM_TOKEN_RE = /^\d{5,15}:[A-Za-z0-9_-]{30,60}$/;
export const TELEGRAM_CHAT_RE = /^-?\d{3,20}$/;

const siteUrl = () => (process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/+$/, "");

/** Clés VAPID du site : créées et gardées en base au premier besoin. */
export async function pushKeys(): Promise<{ publicKey: string; privateKey: string }> {
  const cfg = await getSetting("notifications");
  if (cfg.pushPublicKey && cfg.pushPrivateKey) return { publicKey: cfg.pushPublicKey, privateKey: cfg.pushPrivateKey };
  const k = webpush.generateVAPIDKeys();
  await saveSetting("notifications", { ...cfg, pushPublicKey: k.publicKey, pushPrivateKey: k.privateKey }, "system");
  return k;
}

/** Texte du message Telegram (sans mise en forme : rien à échapper). */
export function telegramText(a: AdminAlert, base = siteUrl()): string {
  return `${a.title}\n${a.body}${base ? `\n${base}${a.path}` : ""}`;
}

export async function sendTelegram(cfg: Pick<NotificationSettings, "telegramToken" | "telegramChatId">, text: string): Promise<boolean> {
  if (!TELEGRAM_TOKEN_RE.test(cfg.telegramToken) || !TELEGRAM_CHAT_RE.test(cfg.telegramChatId)) return false;
  try {
    const res = await fetch(`https://api.telegram.org/bot${cfg.telegramToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: cfg.telegramChatId, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(5000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Envoie à tous les appareils abonnés ; un appareil désinscrit (404/410) est retiré. */
export async function sendPushToAll(a: AdminAlert): Promise<number> {
  const subs = await db().pushSubscription.findMany();
  if (subs.length === 0) return 0;
  const keys = await pushKeys();
  const subject = siteUrl().startsWith("https://") ? siteUrl() : "mailto:admin@example.invalid";
  const payload = JSON.stringify({ title: a.title, body: a.body, url: a.path, tag: a.tag ?? null });
  let sent = 0;
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
          vapidDetails: { subject, publicKey: keys.publicKey, privateKey: keys.privateKey },
          TTL: 24 * 3600,
          timeout: 5000,
        });
        sent++;
        await db().pushSubscription.update({ where: { id: s.id }, data: { lastOkAt: new Date() } });
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await db().pushSubscription.delete({ where: { id: s.id } }).catch(() => undefined);
      }
    }),
  );
  return sent;
}

/** Envoie une alerte sur tous les canaux actifs pour ce type d'événement. Ne lève jamais d'erreur. */
export async function notifyAdmins(a: AdminAlert, event: keyof NotificationSettings["events"]): Promise<void> {
  try {
    const cfg = await getSetting("notifications");
    if (!cfg.events[event]) return;
    await Promise.all([cfg.telegramEnabled ? sendTelegram(cfg, telegramText(a)) : Promise.resolve(false), sendPushToAll(a)]);
  } catch (e) {
    console.error("notification admin non envoyée :", (e as Error).message);
  }
}
