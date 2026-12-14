"use server";

import { autoWhatsapp } from "@/lib/notify/whatsapp";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { clientFingerprint } from "@/lib/clientIp";
import { db } from "@/lib/db";
import {
  ADMIN_COOKIE,
  OWNER_UID,
  adminEnabled,
  forgetLoginAttempt,
  newSessionToken,
  ownerPasswordMatches,
  ownerSessionVersion,
  recordLoginFailure,
  requireAdmin,
  startLoginAttempt,
} from "@/lib/admin/auth";
import { normalizeLogin, verifyPassword } from "@/lib/admin/passwords";
import { checkOwnerSecondFactor } from "@/lib/admin/ownerTotp";
import { changeOrderStatus, ORDER_STATUSES } from "@/lib/admin/orderStatus";
import { TRACKING_RE, TRACKING_URL_RE } from "@/lib/admin/trackingMessage";
import { createCodeBatch, MAX_BATCH, BATCH_RE } from "@/lib/admin/codeBatches";
import { normalizePromo } from "@/lib/promoRules";
import { parseRateFile, type RateRow } from "@/lib/shipping/rateFile";
import { currentRates, diffRates, saveRates, type RateChange } from "@/lib/shipping/saveRates";
import { rateFileToCsv } from "@/lib/shipping/spreadsheet";
import { WILAYAS } from "@/config/wilayas";

const audit = (actor: string, action: string, target: string, meta: object = {}) => db().auditLog.create({ data: { actor, action, target, meta } });
const go = (path: string, msg: { ok?: string; erreur?: string }): never => redirect(`${path}?${new URLSearchParams(msg as Record<string, string>)}`);
/** Le site public relit prix, options et tarifs à chaque page : on vide les caches. */
const refreshSite = () => revalidatePath("/", "layout");

/* ---------------- Connexion ---------------- */

export async function loginAction(_: string | null, form: FormData): Promise<string | null> {
  const fp = await clientFingerprint();
  const login = normalizeLogin(String(form.get("login") ?? "")).slice(0, 60);
  const password = String(form.get("password") ?? "").slice(0, 200);
  const attempt = await startLoginAttempt(fp, login || "admin");
  if (attempt.blocked) return "Trop d'essais. Réessayez dans 15 minutes.";
  let token: string | null = null;
  let actor = "admin";
  if (login === "" || login === "admin") {
    if (!adminEnabled()) return "L'accès du propriétaire n'est pas activé (mot de passe non configuré sur le serveur).";
    if (ownerPasswordMatches(password)) {
      // Double vérification activée : code de l'application (ou code de secours) obligatoire.
      const second = await checkOwnerSecondFactor(String(form.get("otp") ?? "").slice(0, 20));
      if (second === "bad") {
        await recordLoginFailure("admin");
        return "Code de vérification manquant ou incorrect. Ouvrez votre application d'authentification et tapez le code à 6 chiffres.";
      }
      if (second === "recovery") await audit("admin", "admin.recovery_code_used", "admin");
      token = newSessionToken(OWNER_UID, "ADMIN", ownerSessionVersion());
    }
  } else {
    const u = await db().adminUser.findUnique({ where: { login } });
    // Même temps de calcul que le compte existe ou non.
    const ok = verifyPassword(password, u?.passwordHash ?? "c2VsLXZpZGU:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
    if (u && ok) {
      if (!u.active) return "Ce compte est désactivé. Demandez à l'administrateur de le réactiver.";
      token = newSessionToken(u.id, u.role, u.sessionVersion);
      actor = `admin:${u.login}`;
      await db().adminUser.update({ where: { id: u.id }, data: { lastLoginAt: new Date() } });
    }
  }
  if (!token) {
    await recordLoginFailure(login || "admin");
    return login ? "Identifiant ou mot de passe incorrect." : "Mot de passe incorrect.";
  }
  await forgetLoginAttempt(attempt.id);
  (await cookies()).set(ADMIN_COOKIE, token, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 12 * 3600,
  });
  await audit(actor, "admin.login", actor);
  redirect("/admin");
}

export async function logoutAction(): Promise<void> {
  (await cookies()).delete(ADMIN_COOKIE);
  redirect("/admin/connexion");
}

/* ---------------- Commandes ---------------- */

export async function setOrderStatusAction(form: FormData): Promise<void> {
  const me = await requireAdmin("orders");
  const number = String(form.get("number") ?? "");
  const status = z.enum(ORDER_STATUSES).safeParse(form.get("status"));
  const back = String(form.get("back") ?? "");
  const page = back.startsWith("/admin/commandes") ? back.split("?")[0] : "/admin/commandes";
  if (!status.success || !/^DK-[0-9A-Z]{6}$/.test(number)) go(page, { erreur: "État invalide." });
  const r = await changeOrderStatus(number, status.data!, me.actor);
  if (r === "notFound") go("/admin/commandes", { erreur: "Commande introuvable." });
  go(page, { ok: `Commande ${number} mise à jour.` });
}

/** Numéro de colis saisi (ou effacé) pour une commande confirmée ou expédiée. */
export async function setTrackingAction(form: FormData): Promise<void> {
  const me = await requireAdmin("orders");
  const number = String(form.get("number") ?? "");
  const tracking = String(form.get("tracking") ?? "").replace(/\s+/g, "").toUpperCase();
  const back = String(form.get("back") ?? "").startsWith("/admin/commandes") ? String(form.get("back")) : "/admin/commandes";
  if (!/^DK-[0-9A-Z]{6}$/.test(number)) go(back, { erreur: "Commande invalide." });
  if (tracking && !TRACKING_RE.test(tracking)) go(back, { erreur: "Numéro de colis : lettres, chiffres et tirets seulement." });
  const done = await db().order.updateMany({ where: { number }, data: { trackingNumber: tracking || null } });
  if (done.count === 0) go(back, { erreur: "Commande introuvable." });
  await audit(me.actor, "order.tracking", number, { tracking: tracking || null });
  // Numéro saisi après le passage en « Expédiée » : message de suivi automatique, si activé.
  if (tracking) await autoWhatsapp(number, "tracking");
  go(back.split("?")[0], { ok: tracking ? `Numéro de colis enregistré pour ${number}.` : `Numéro de colis retiré pour ${number}.` });
}

/* ---------------- Commandes non terminées ---------------- */

const LEAD_ACTIONS = { CONTACTED: "Marqué comme relancé.", DISMISSED: "Retiré de la liste.", NEW: "Remis dans « À relancer »." } as const;

export async function setLeadStatusAction(form: FormData): Promise<void> {
  const me = await requireAdmin("orders");
  const id = String(form.get("id") ?? "");
  const status = z.enum(["CONTACTED", "DISMISSED", "NEW"]).safeParse(form.get("status"));
  const back = String(form.get("back") ?? "") === "CONTACTED" ? "/admin/relances?vue=relances" : "/admin/relances";
  if (!status.success || !/^[a-z0-9]{10,40}$/.test(id)) go(back, { erreur: "Action invalide." });
  const done = await db().checkoutLead.updateMany({
    where: { id, status: { in: ["NEW", "CONTACTED", "DISMISSED"] } },
    data: status.data === "CONTACTED" ? { status: "CONTACTED", contactedAt: new Date(), contactedBy: me.actor } : { status: status.data! },
  });
  if (done.count === 0) go(back, { erreur: "Fiche introuvable (déjà devenue une commande ?)." });
  await audit(me.actor, "lead.status", id, { status: status.data });
  revalidatePath("/admin/relances");
  go(back, { ok: LEAD_ACTIONS[status.data!] });
}

/* ---------------- Prix et options ---------------- */

const priceInput = z.coerce.number().int().min(0).max(10_000_000);

export async function savePricesAction(form: FormData): Promise<void> {
  const me = await requireAdmin("prices");
  const market = await db().market.findUniqueOrThrow({ where: { code: "DZ" } });
  const products = await db().product.findMany({ where: { kind: { in: ["KIT", "ACCESSORY"] } } });
  for (const p of products) {
    const raw = form.get(`price_${p.slug}`);
    if (raw === null) continue;
    const active = form.get(`active_${p.slug}`) === "on";
    if (String(raw).trim() === "") {
      if (p.kind === "KIT") go("/admin/prix", { erreur: "Le kit doit avoir un prix." });
      await db().price.deleteMany({ where: { productId: p.id, marketId: market.id } });
    } else {
      const amount = priceInput.safeParse(String(raw).replace(/\s/g, ""));
      if (!amount.success) go("/admin/prix", { erreur: `Prix invalide pour « ${(p.names as { fr: string }).fr} ».` });
      const data = { amountMinor: amount.data! * 100, currency: market.currency };
      await db().price.upsert({ where: { productId_marketId: { productId: p.id, marketId: market.id } }, update: data, create: { ...data, productId: p.id, marketId: market.id } });
    }
    if (p.kind === "ACCESSORY") await db().product.update({ where: { id: p.id }, data: { active } });
  }
  await audit(me.actor, "prices.saved", "DZ");
  refreshSite();
  go("/admin/prix", { ok: "Prix enregistrés. Le site affiche déjà les nouveaux prix." });
}

/* ---------------- Codes promo ---------------- */

const promoSchema = z
  .object({
    code: z.string().transform((v, ctx) => normalizePromo(v) ?? (ctx.addIssue({ code: "custom", message: "Code : 3 à 30 lettres, chiffres, - ou _." }), z.NEVER)),
    kind: z.enum(["PERCENT", "FIXED"]),
    scope: z.enum(["KIT", "ORDER", "SHIPPING"]),
    value: z.coerce.number().int("Valeur : nombre entier.").min(1, "Valeur : au moins 1."),
    minOrder: z.string().optional(),
    startsAt: z.string().optional(),
    endsAt: z.string().optional(),
    maxUses: z.string().optional(),
    maxUsesPerPhone: z.string().optional(),
    note: z.string().trim().max(200).optional(),
    showBadge: z.string().optional(),
  })
  .refine((p) => p.kind !== "PERCENT" || p.value <= (p.scope === "SHIPPING" ? 100 : 90), { message: "Pourcentage : 90 % au plus sur les articles, 100 % sur la livraison." });

const optInt = (v: string | undefined) => (v && v.trim() !== "" ? Math.max(0, Math.round(Number(v.replace(/\s/g, "")))) : null);
const optDate = (v: string | undefined, endOfDay = false) => (v ? new Date(`${v}T${endOfDay ? "23:59:59" : "00:00:00"}+01:00`) : null);

export async function createPromoAction(form: FormData): Promise<void> {
  const me = await requireAdmin("promos");
  const parsed = promoSchema.safeParse(Object.fromEntries(form.entries()));
  if (!parsed.success) go("/admin/promos", { erreur: parsed.error!.issues[0].message });
  const p = parsed.data!;
  if (await db().promoCode.findUnique({ where: { code: p.code } })) go("/admin/promos", { erreur: `Le code ${p.code} existe déjà.` });
  const startsAt = optDate(p.startsAt);
  const endsAt = optDate(p.endsAt, true);
  if (startsAt && endsAt && endsAt < startsAt) go("/admin/promos", { erreur: "La date de fin est avant la date de début." });
  const minOrder = optInt(p.minOrder);
  await db().promoCode.create({
    data: {
      code: p.code,
      kind: p.kind,
      scope: p.scope,
      value: p.kind === "FIXED" ? p.value * 100 : p.value,
      currency: p.kind === "FIXED" ? "DZD" : null,
      minOrderMinor: minOrder === null ? null : minOrder * 100,
      startsAt,
      endsAt,
      maxUses: optInt(p.maxUses) || null,
      maxUsesPerPhone: optInt(p.maxUsesPerPhone) || null,
      note: p.note || null,
      showBadge: p.showBadge === "on",
    },
  });
  await audit(me.actor, "promo.created", p.code);
  if (p.showBadge === "on") refreshSite();
  go("/admin/promos", { ok: `Code ${p.code} créé.` });
}

export async function togglePromoAction(form: FormData): Promise<void> {
  const me = await requireAdmin("promos");
  const code = normalizePromo(String(form.get("code") ?? ""));
  if (!code) go("/admin/promos", { erreur: "Code inconnu." });
  const p = await db().promoCode.findUnique({ where: { code: code! } });
  if (!p) go("/admin/promos", { erreur: "Code inconnu." });
  await db().promoCode.update({ where: { code: code! }, data: { active: !p!.active } });
  await audit(me.actor, p!.active ? "promo.disabled" : "promo.enabled", code!);
  if (p!.showBadge) refreshSite();
  go("/admin/promos", { ok: `Code ${code} ${p!.active ? "désactivé" : "activé"}.` });
}

/** Annonce (ou retire) le code dans le badge jaune du site. */
export async function toggleBadgePromoAction(form: FormData): Promise<void> {
  const me = await requireAdmin("promos");
  const code = normalizePromo(String(form.get("code") ?? ""));
  if (!code) go("/admin/promos", { erreur: "Code inconnu." });
  const p = await db().promoCode.findUnique({ where: { code: code! } });
  if (!p) go("/admin/promos", { erreur: "Code inconnu." });
  await db().promoCode.update({ where: { code: code! }, data: { showBadge: !p!.showBadge } });
  await audit(me.actor, p!.showBadge ? "promo.badge.hidden" : "promo.badge.shown", code!);
  refreshSite();
  go("/admin/promos", { ok: p!.showBadge ? `Code ${code} retiré du site.` : `Code ${code} annoncé sur le site.` });
}

/* ---------------- Livraison ---------------- */

const carrierCode = z.string().regex(/^[a-z][a-z0-9]{1,29}$/, "Identifiant : lettres minuscules et chiffres, sans espace (ex. « yalidine »).");

export async function addCarrierAction(form: FormData): Promise<void> {
  const me = await requireAdmin("delivery");
  const code = carrierCode.safeParse(String(form.get("code") ?? "").trim().toLowerCase());
  const name = String(form.get("name") ?? "").trim().slice(0, 60);
  const logo = String(form.get("logoUrl") ?? "").trim();
  if (!code.success) go("/admin/livraison", { erreur: code.error!.issues[0].message });
  if (name.length < 2) go("/admin/livraison", { erreur: "Indiquez le nom de la société." });
  if (logo && !/^(https:\/\/|\/)[^\s"'<>]{1,300}$/.test(logo)) go("/admin/livraison", { erreur: "Logo : adresse https:// ou chemin commençant par /." });
  if (await db().carrier.findUnique({ where: { code: code.data! } })) go("/admin/livraison", { erreur: "Cette société existe déjà." });
  const market = await db().market.findUniqueOrThrow({ where: { code: "DZ" } });
  await db().$transaction([
    db().carrier.create({ data: { code: code.data!, name, logoUrl: logo || null, active: false } }),
    ...["home", "desk"].map((k) =>
      db().deliveryMethod.upsert({
        where: { marketId_code: { marketId: market.id, code: `${code.data}_${k}` } },
        update: { provider: code.data!, active: true },
        create: { marketId: market.id, code: `${code.data}_${k}`, provider: code.data!, active: true },
      }),
    ),
  ]);
  await audit(me.actor, "carrier.created", code.data!);
  go(`/admin/livraison/${code.data}`, { ok: `${name} ajoutée (inactive). Ajoutez ses tarifs puis activez-la.` });
}

export async function updateCarrierAction(form: FormData): Promise<void> {
  const me = await requireAdmin("delivery");
  const code = carrierCode.safeParse(String(form.get("code") ?? ""));
  if (!code.success) go("/admin/livraison", { erreur: "Société inconnue." });
  const c = await db().carrier.findUnique({ where: { code: code.data! } });
  if (!c) go("/admin/livraison", { erreur: "Société inconnue." });
  const back = `/admin/livraison/${c!.code}`;
  const name = String(form.get("name") ?? c!.name).trim().slice(0, 60) || c!.name;
  const logo = String(form.get("logoUrl") ?? "").trim();
  if (logo && !/^(https:\/\/|\/)[^\s"'<>]{1,300}$/.test(logo)) go(back, { erreur: "Logo : adresse https:// ou chemin commençant par /." });
  const trackingUrl = String(form.get("trackingUrl") ?? "").trim();
  if (trackingUrl && !TRACKING_URL_RE.test(trackingUrl)) go(back, { erreur: "Adresse de suivi : elle doit commencer par https:// (ex. https://exemple.dz/suivi/{code})." });
  const active = form.get("active") === "on";
  const home = form.get("home") === "on";
  const desk = form.get("desk") === "on";
  if (active && !home && !desk) go(back, { erreur: "Une société active doit proposer le domicile, le bureau ou les deux." });
  if (!active && (await db().carrier.count({ where: { active: true, code: { not: c!.code } } })) === 0) {
    go(back, { erreur: "Il faut au moins une société active : sinon plus personne ne peut commander." });
  }
  await db().carrier.update({ where: { code: c!.code }, data: { name, logoUrl: logo || null, trackingUrl: trackingUrl || null, active } });
  await db().deliveryMethod.updateMany({ where: { provider: c!.code, code: { endsWith: "_home" } }, data: { active: home } });
  await db().deliveryMethod.updateMany({ where: { provider: c!.code, code: { endsWith: "_desk" } }, data: { active: desk } });
  await audit(me.actor, "carrier.updated", c!.code, { active, home, desk });
  refreshSite();
  go(back, { ok: "Société enregistrée." });
}

/** Tableau des tarifs modifié à la main (69 wilayas × domicile / bureau). */
export async function saveRatesTableAction(form: FormData): Promise<void> {
  const me = await requireAdmin("delivery");
  const code = carrierCode.safeParse(String(form.get("code") ?? ""));
  if (!code.success || !(await db().carrier.findUnique({ where: { code: code.data } }))) go("/admin/livraison", { erreur: "Société inconnue." });
  const back = `/admin/livraison/${code.data}`;
  const rows: RateRow[] = [];
  for (const w of WILAYAS) {
    const cell = (k: string) => {
      const v = String(form.get(`${k}_${w.code}`) ?? "").replace(/\s/g, "");
      if (v === "") return null;
      const n = Number(v);
      return Number.isInteger(n) && n >= 0 && n <= 100_000 ? n : NaN;
    };
    const home = cell("home");
    const desk = cell("desk");
    if (Number.isNaN(home) || Number.isNaN(desk)) go(back, { erreur: `Montant invalide pour la wilaya ${w.code} - ${w.fr}.` });
    rows.push({ zone: w.code, home, desk });
  }
  const r = await saveRates(db(), code.data!, rows, "admin");
  await audit(me.actor, "rates.saved", code.data!, r);
  refreshSite();
  go(back, { ok: `Tarifs enregistrés (${r.set} montants).` });
}

export type RatePreview =
  | { ok: true; fileName: string; rows: RateRow[]; changes: RateChange[]; unchanged: number }
  | { ok: false; errors: string[] };

/** Étape 1 de l'import : lit le fichier et montre les changements, sans rien enregistrer. */
export async function previewRateFileAction(_: RatePreview | null, form: FormData): Promise<RatePreview> {
  await requireAdmin("delivery");
  const code = carrierCode.safeParse(String(form.get("code") ?? ""));
  const file = form.get("file");
  if (!code.success) return { ok: false, errors: ["Société inconnue."] };
  if (!(file instanceof File) || file.size === 0) return { ok: false, errors: ["Choisissez un fichier Excel (.xlsx) ou CSV."] };
  if (file.size > 2 * 1024 * 1024) return { ok: false, errors: ["Fichier trop lourd (2 Mo au plus)."] };
  if (!/\.(xlsx|csv|txt)$/i.test(file.name)) return { ok: false, errors: ["Format accepté : .xlsx ou .csv."] };
  let csv: string;
  try {
    csv = await rateFileToCsv(file.name, await file.arrayBuffer());
  } catch {
    return { ok: false, errors: ["Fichier illisible. Enregistrez-le en .xlsx ou en .csv puis réessayez."] };
  }
  const parsed = parseRateFile(csv);
  if (!parsed.ok) return { ok: false, errors: parsed.errors.slice(0, 20) };
  const changes = diffRates(await currentRates(db(), code.data), parsed.rows);
  return { ok: true, fileName: file.name, rows: parsed.rows, changes, unchanged: parsed.rows.length * 2 - changes.length };
}

/** Étape 2 de l'import : enregistre les lignes vérifiées à l'étape 1. */
export async function applyRateFileAction(form: FormData): Promise<void> {
  const me = await requireAdmin("delivery");
  const code = carrierCode.safeParse(String(form.get("code") ?? ""));
  if (!code.success) go("/admin/livraison", { erreur: "Société inconnue." });
  const back = `/admin/livraison/${code.data}`;
  const rows = z
    .array(z.object({ zone: z.string().refine((z0) => WILAYAS.some((w) => w.code === z0)), home: z.number().int().min(0).max(100_000).nullable(), desk: z.number().int().min(0).max(100_000).nullable() }))
    .max(WILAYAS.length)
    .safeParse(JSON.parse(String(form.get("rows") ?? "[]")));
  if (!rows.success) go(back, { erreur: "Import invalide, recommencez." });
  const r = await saveRates(db(), code.data!, rows.data!, `fichier:${String(form.get("fileName") ?? "").slice(0, 80)}`);
  await audit(me.actor, "rates.imported", code.data!, r);
  refreshSite();
  go(back, { ok: `Import terminé : ${r.set} montants enregistrés, ${r.cleared} supprimés.` });
}

/* ---------------- Codes d'activation ---------------- */

export async function createCodesAction(form: FormData): Promise<void> {
  const me = await requireAdmin("codes");
  const count = Number(String(form.get("count") ?? "").trim());
  const batch = String(form.get("batch") ?? "").trim();
  if (!BATCH_RE.test(batch)) go("/admin/codes", { erreur: "Nom de lot invalide (lettres, chiffres et tirets seulement)." });
  if (!Number.isInteger(count) || count < 1 || count > MAX_BATCH) go("/admin/codes", { erreur: `Indiquez un nombre de codes entre 1 et ${MAX_BATCH}.` });
  const created = await createCodeBatch(db(), batch, count);
  await audit(me.actor, "codes.created", batch, { created });
  go("/admin/codes", { ok: `${created} codes créés dans le lot ${batch}.` });
}
