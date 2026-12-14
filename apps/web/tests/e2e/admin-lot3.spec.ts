import "dotenv/config";
import { createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";

/** Comptes à brancher plus tard : sociétés de livraison (API), WhatsApp Business et assistant. */
const PASSWORD = process.env.ADMIN_PASSWORD ?? "dev-admin-pass-123";
const sql = (q: string) => execFileSync("psql", [process.env.DATABASE_URL!, "-qtAc", q]).toString().trim();
const uniquePhone = () => `06${String(Date.now()).slice(-8)}`;
const APP_SECRET = "0123456789abcdef0123456789abcdef";

async function login(page: Page) {
  await page.goto("/admin/connexion");
  await page.getByLabel("Mot de passe").fill(PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

async function manualOrder(page: Page, confirmed: boolean): Promise<string> {
  await page.goto("/admin/commandes/nouvelle");
  await page.getByLabel("D'où vient la commande ?").selectOption("instagram");
  await page.getByLabel("Nom et prénom").fill("Lina Colis");
  await page.getByLabel("Téléphone mobile").fill(uniquePhone());
  await page.getByLabel("Wilaya").selectOption("16");
  await page.getByLabel("Commune").fill("Bab Ezzouar");
  await page.getByLabel("Frais de livraison (DA)").fill("500");
  if (!confirmed) await page.getByLabel(/Déjà confirmée/).uncheck();
  await page.getByRole("button", { name: "Enregistrer la commande" }).click();
  await expect(page).toHaveURL(/\/admin\/commandes\/DK-[0-9A-Z]{6}\?ok=/);
  return new URL(page.url()).pathname.split("/").pop()!;
}

test.describe("admin, lot 3 : comptes à brancher", () => {
  test.skip(({ isMobile }) => isMobile, "un seul passage suffit (données partagées)");
  test.describe.configure({ mode: "serial" });

  test.afterAll(() => {
    sql(`DELETE FROM "Setting" WHERE key IN ('carrierApi', 'whatsapp', 'assistant')`);
  });

  test("compte API d'une société : enregistré sans être réaffiché, création du colis proposée", async ({ page }) => {
    sql(`DELETE FROM "Setting" WHERE key = 'carrierApi'`);
    await login(page);
    await page.goto("/admin/livraison/zrexpress");
    const card = page.locator("#api");
    await expect(card).toContainText("Pas encore de compte");
    // Activer sans wilaya de départ : refusé.
    await card.getByLabel("Identifiant du compte (Tenant)").fill("tenant-demo-1234");
    await card.getByLabel("Clé API").fill("cle-secrete-demo-98765");
    await card.getByLabel("Créer les colis par l'API").check();
    await card.getByRole("button", { name: "Enregistrer le compte" }).click();
    await expect(page.locator(".a-flash-error")).toContainText("wilaya de départ");
    // Enregistré, puis activé avec la wilaya de départ.
    await page.locator("#api").getByLabel("Identifiant du compte (Tenant)").fill("tenant-demo-1234");
    await page.locator("#api").getByLabel("Clé API").fill("cle-secrete-demo-98765");
    await page.locator("#api").getByLabel("Wilaya de départ des colis").selectOption("16");
    await page.locator("#api").getByLabel("Créer les colis par l'API").check();
    await page.locator("#api").getByRole("button", { name: "Enregistrer le compte" }).click();
    await expect(page.getByRole("status")).toHaveText("Compte API enregistré.");
    await expect(page.locator("#api")).toContainText("Actif");
    const html = await page.content();
    expect(html).not.toContain("cle-secrete-demo-98765");
    expect(html).not.toContain("tenant-demo-1234");
    await expect(page.locator("#api").getByLabel("Identifiant du compte (Tenant)")).toHaveAttribute("placeholder", /…1234/);
    // Enregistrer à nouveau sans retaper : les identifiants sont gardés.
    await page.locator("#api").getByRole("button", { name: "Enregistrer le compte" }).click();
    expect(sql(`SELECT value->'zrexpress'->>'apiToken' FROM "Setting" WHERE key = 'carrierApi'`)).toBe("cle-secrete-demo-98765");
    expect(sql(`SELECT count(*) FROM "AuditLog" WHERE action = 'settings.carrier_api' AND meta::text LIKE '%cle-secrete%'`)).toBe("0");

    // Fiche d'une commande confirmée livrée par cette société : bouton « Créer le colis ».
    const number = await manualOrder(page, true);
    sql(`UPDATE "Order" SET "deliveryMethodId" = (SELECT id FROM "DeliveryMethod" WHERE code = 'zrexpress_home') WHERE number = '${number}'`);
    await page.goto(`/admin/commandes/${number}`);
    const create = page.getByRole("button", { name: /Créer le colis chez/ });
    await expect(create).toBeVisible();
    // Pas de vrai compte ici : la société refuse ou ne répond pas, le message est lisible et rien n'est enregistré.
    await create.click();
    await expect(page.locator(".a-flash-error")).toContainText(number);
    expect(sql(`SELECT coalesce("trackingNumber", '') FROM "Order" WHERE number = '${number}'`)).toBe("");
    // Action groupée proposée dans la liste.
    await page.goto(`/admin/commandes?q=${number}`);
    await expect(page.getByRole("button", { name: "Créer les colis (commandes confirmées)" })).toBeVisible();

    // Effacer les identifiants : le bouton disparaît.
    await page.goto("/admin/livraison/zrexpress");
    await page.locator("#api").getByRole("button", { name: "Effacer les identifiants" }).click();
    await expect(page.locator("#api")).toContainText("Pas encore de compte");
    await page.goto(`/admin/commandes/${number}`);
    await expect(page.getByRole("button", { name: /Créer le colis chez/ })).toHaveCount(0);
  });

  test("WhatsApp Business : réglages, webhook signé, « Oui » confirme la commande", async ({ page, request }) => {
    sql(`DELETE FROM "Setting" WHERE key = 'whatsapp'`);
    await login(page);
    await page.goto("/admin/whatsapp");
    await expect(page.getByText("Pas encore de compte")).toBeVisible();
    await page.getByLabel("Jeton d'accès").fill("court");
    await page.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.locator(".a-flash-error")).toContainText("Jeton d'accès invalide");
    await page.getByLabel("Identifiant du numéro (Phone number ID)").fill("1234567890");
    await page.getByLabel("Jeton d'accès").fill("EAAGdemo" + "x".repeat(40));
    await page.getByLabel("Secret de l'application").fill(APP_SECRET);
    await page.getByLabel("Modèle « confirmation » (nom chez Meta)").fill("confirmation_commande");
    await page.getByLabel("WhatsApp Business actif").check();
    await page.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.getByRole("status")).toHaveText("Réglages WhatsApp Business enregistrés.");
    expect(await page.content()).not.toContain(APP_SECRET);
    const verify = sql(`SELECT value->>'verifyToken' FROM "Setting" WHERE key = 'whatsapp'`);
    expect(verify.length).toBeGreaterThan(10);
    await expect(page.getByText(verify)).toBeVisible();

    // Vérification de l'adresse par Meta.
    const ok = await request.get(`/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=${verify}&hub.challenge=12345`);
    expect(ok.status()).toBe(200);
    expect(await ok.text()).toBe("12345");
    expect((await request.get(`/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=faux&hub.challenge=1`)).status()).toBe(403);

    // Commande à confirmer, avec un message de confirmation déjà envoyé.
    const number = await manualOrder(page, false);
    const wamid = `wamid.test${Date.now()}`;
    sql(`INSERT INTO "WhatsAppMessage" (id, wamid, "orderId", kind, actor, "updatedAt") SELECT 'wa' || substr(md5(random()::text), 1, 20), '${wamid}', id, 'confirmation', 'system', now() FROM "Order" WHERE number = '${number}'`);
    const body = (value: object) => JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "1", changes: [{ field: "messages", value }] }] });
    const post = (raw: string, sig?: string) => request.post("/api/whatsapp/webhook", { data: raw, headers: { "Content-Type": "application/json", "X-Hub-Signature-256": sig ?? "sha256=" + createHmac("sha256", APP_SECRET).update(raw).digest("hex") } });

    // Signature fausse : refusée, rien ne change.
    const reply = body({ messages: [{ from: "213600000000", type: "button", context: { id: wamid }, button: { payload: `CONFIRM:${number}`, text: "Oui, je confirme" } }] });
    expect((await post(reply, "sha256=" + "0".repeat(64))).status()).toBe(401);
    expect(sql(`SELECT status FROM "Order" WHERE number = '${number}'`)).toBe("PENDING");

    // État de remise puis réponse « Oui ».
    expect((await post(body({ statuses: [{ id: wamid, status: "read" }] }))).status()).toBe(200);
    expect((await post(reply)).status()).toBe(200);
    await expect.poll(() => sql(`SELECT status FROM "Order" WHERE number = '${number}'`)).toBe("CONFIRMED");
    expect(sql(`SELECT status || '|' || reply FROM "WhatsAppMessage" WHERE wamid = '${wamid}'`)).toBe("read|confirm");
    expect(sql(`SELECT actor FROM "AuditLog" WHERE action = 'order.status' AND target = '${number}' ORDER BY "createdAt" DESC LIMIT 1`)).toBe("whatsapp");

    // Une question libre devient une note pour l'équipe.
    expect((await post(body({ messages: [{ type: "text", context: { id: wamid }, text: { body: "Je peux changer la couleur du cadre ?" } }] }))).status()).toBe(200);
    await page.goto(`/admin/commandes/${number}`);
    await expect.poll(async () => (await page.reload(), await page.locator("body").textContent())).toContain("changer la couleur du cadre");
    await expect(page.getByLabel("Messages WhatsApp Business")).toContainText("lu");
  });

  test("assistant : clé saisie dans l'admin, jamais réaffichée", async ({ page }) => {
    sql(`DELETE FROM "Setting" WHERE key = 'assistant'`);
    await login(page);
    await page.goto("/admin/assistant");
    await expect(page.getByText("pas encore activé")).toBeVisible();
    await page.getByLabel("Clé API Anthropic").fill("pas-une-cle");
    await page.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.locator(".a-flash-error")).toContainText("sk-ant-");
    const key = "sk-ant-api03-demo" + "A".repeat(30);
    await page.getByLabel("Clé API Anthropic").fill(key);
    await page.getByLabel("Profondeur de réflexion").selectOption("low");
    await page.getByLabel("Assistant actif").check();
    await page.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.getByRole("status")).toHaveText("Réglages de l'assistant enregistrés.");
    expect(await page.content()).not.toContain(key);
    await expect(page.getByLabel("Votre question")).toBeVisible();
    await expect(page.getByRole("link", { name: "Assistant" })).toBeVisible();
    expect(sql(`SELECT value->>'effort' FROM "Setting" WHERE key = 'assistant'`)).toBe("low");
    await page.getByRole("button", { name: "Effacer la clé" }).click();
    await expect(page.getByText("pas encore activé")).toBeVisible();
  });
});
