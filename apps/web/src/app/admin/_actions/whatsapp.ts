"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin/auth";
import { audit, go, str } from "@/lib/admin/actionHelpers";
import { sendOrderWhatsapp, testWhatsapp } from "@/lib/notify/whatsapp";
import { getSetting, saveSetting, whatsappSchema } from "@/lib/settings";

const PAGE = "/admin/whatsapp";
const TOKEN_RE = /^[A-Za-z0-9_\-.|]{20,600}$/;
const SECRET_RE = /^[a-f0-9]{32}$/i;
const TEMPLATE_RE = /^[a-z0-9_]{0,512}$/;
const LANG_RE = /^[a-z]{2,3}(_[A-Z]{2})?$/;

export async function saveWhatsappAction(form: FormData): Promise<void> {
  const me = await requireAdmin("settings");
  const cur = await getSetting("whatsapp");
  // Champs secrets laissés vides : on garde la valeur enregistrée (jamais réaffichée).
  const accessToken = str(form, "accessToken", 600) || cur.accessToken;
  const appSecret = str(form, "appSecret", 100) || cur.appSecret;
  const phoneNumberId = str(form, "phoneNumberId", 30);
  const templates = { confirmation: str(form, "tplConfirmation", 512).toLowerCase(), tracking: str(form, "tplTracking", 512).toLowerCase() };
  const languages = { fr: str(form, "langFr", 10) || "fr", en: str(form, "langEn", 10) || "en", ar: str(form, "langAr", 10) || "ar" };
  const enabled = form.get("enabled") === "on";
  if (accessToken && !TOKEN_RE.test(accessToken)) go(PAGE, { erreur: "Jeton d'accès invalide : copiez-le en entier, sans espace." });
  if (appSecret && !SECRET_RE.test(appSecret)) go(PAGE, { erreur: "Secret de l'application invalide : 32 caractères (chiffres et lettres a à f)." });
  if (!/^\d{0,30}$/.test(phoneNumberId)) go(PAGE, { erreur: "Identifiant du numéro : uniquement des chiffres (pas le numéro de téléphone lui-même)." });
  if (!TEMPLATE_RE.test(templates.confirmation) || !TEMPLATE_RE.test(templates.tracking)) go(PAGE, { erreur: "Nom de modèle : lettres minuscules, chiffres et _ seulement, comme chez Meta." });
  if (!Object.values(languages).every((l) => LANG_RE.test(l))) go(PAGE, { erreur: "Code de langue invalide (ex. fr, en_US, ar)." });
  if (enabled && (!accessToken || !phoneNumberId)) go(PAGE, { erreur: "Renseignez le jeton d'accès et l'identifiant du numéro avant d'activer." });
  const next = whatsappSchema.parse({
    ...cur,
    enabled,
    accessToken,
    appSecret,
    phoneNumberId,
    templates,
    languages,
    verifyToken: cur.verifyToken || randomBytes(18).toString("base64url"),
    autoConfirmation: form.get("autoConfirmation") === "on",
    autoTracking: form.get("autoTracking") === "on",
    ...(accessToken !== cur.accessToken || phoneNumberId !== cur.phoneNumberId ? { lastTestOk: null } : {}),
  });
  await saveSetting("whatsapp", next, me.actor);
  await audit(me.actor, "settings.whatsapp", "whatsapp", { enabled, autoConfirmation: next.autoConfirmation, autoTracking: next.autoTracking, tokenChanged: accessToken !== cur.accessToken });
  go(PAGE, { ok: "Réglages WhatsApp Business enregistrés." });
}

/** Crée le jeton de vérification du webhook (à coller chez Meta) ou en crée un nouveau. */
export async function newVerifyTokenAction(): Promise<void> {
  const me = await requireAdmin("settings");
  const cur = await getSetting("whatsapp");
  await saveSetting("whatsapp", { ...cur, verifyToken: randomBytes(18).toString("base64url") }, me.actor);
  await audit(me.actor, "settings.whatsapp", "whatsapp", { verifyToken: "nouveau" });
  go(PAGE, { ok: "Nouveau jeton de vérification créé : recopiez-le chez Meta." });
}

export async function clearWhatsappAction(): Promise<void> {
  const me = await requireAdmin("settings");
  const cur = await getSetting("whatsapp");
  await saveSetting("whatsapp", { ...cur, enabled: false, accessToken: "", appSecret: "", lastTestOk: null }, me.actor);
  await audit(me.actor, "settings.whatsapp", "whatsapp", { cleared: true });
  go(PAGE, { ok: "Jeton et secret effacés, WhatsApp Business désactivé." });
}

export async function testWhatsappAction(): Promise<void> {
  const me = await requireAdmin("settings");
  const r = await testWhatsapp();
  const cur = await getSetting("whatsapp");
  await saveSetting("whatsapp", { ...cur, lastTestOk: r.ok }, me.actor);
  await audit(me.actor, "settings.whatsapp_test", "whatsapp", { ok: r.ok });
  go(PAGE, r.ok ? { ok: "Connexion à WhatsApp Business réussie." } : { erreur: r.error });
}

/** Boutons de la fiche commande : envoi du modèle de confirmation ou de suivi. */
export async function sendOrderWhatsappAction(form: FormData): Promise<void> {
  const me = await requireAdmin("orders");
  const number = str(form, "number", 20);
  if (!/^DK-[0-9A-Z]{6}$/.test(number)) go("/admin/commandes", { erreur: "Commande invalide." });
  const kind = form.get("kind") === "tracking" ? "tracking" : "confirmation";
  const page = `/admin/commandes/${number}`;
  const r = await sendOrderWhatsapp(number, kind, me.actor);
  revalidatePath(page);
  go(page, r.ok ? { ok: kind === "tracking" ? "Message de suivi envoyé sur WhatsApp." : "Demande de confirmation envoyée sur WhatsApp." } : { erreur: r.error });
}
