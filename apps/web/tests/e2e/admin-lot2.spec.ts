import "dotenv/config";
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { totpAt } from "../../src/lib/admin/totp";

/** Saisie manuelle, actions groupées, bons de préparation, statistiques, alertes, portraits et double vérification. */
const PASSWORD = process.env.ADMIN_PASSWORD ?? "dev-admin-pass-123";
const sql = (q: string) => execFileSync("psql", [process.env.DATABASE_URL!, "-qtAc", q]).toString().trim();
const uniquePhone = () => `05${String(Date.now()).slice(-8)}`;

async function login(page: Page, otp?: string, ok = true) {
  await page.goto("/admin/connexion");
  await page.getByLabel("Mot de passe").fill(PASSWORD);
  if (otp !== undefined) await page.getByLabel("Code de vérification").fill(otp);
  await page.getByRole("button", { name: "Se connecter" }).click();
  if (ok) await expect(page).toHaveURL(/\/admin$/);
}

async function manualOrder(page: Page, phone: string, opts: { confirmed?: boolean; source?: string } = {}): Promise<string> {
  await page.goto("/admin/commandes/nouvelle");
  await page.getByLabel("D'où vient la commande ?").selectOption(opts.source ?? "instagram");
  await page.getByLabel("Nom et prénom").fill("Nadia Manuelle");
  await page.getByLabel("Téléphone mobile").fill(phone);
  await page.getByLabel("Wilaya").selectOption("31");
  await page.getByLabel("Commune").fill("Oran");
  await page.getByLabel("Frais de livraison (DA)").fill("700");
  if (opts.confirmed === false) await page.getByLabel(/Déjà confirmée/).uncheck();
  await page.getByRole("button", { name: "Enregistrer la commande" }).click();
  await expect(page).toHaveURL(/\/admin\/commandes\/DK-[0-9A-Z]{6}\?ok=/);
  return new URL(page.url()).pathname.split("/").pop()!;
}

test.describe("admin, lot 2", () => {
  test.skip(({ isMobile }) => isMobile, "un seul passage suffit (données partagées)");
  test.describe.configure({ mode: "serial" });

  test("commande saisie à la main : prix du site, origine, stock, journal", async ({ page }) => {
    await login(page);
    await page.goto("/admin/commandes/nouvelle");
    await page.getByLabel("D'où vient la commande ?").selectOption("whatsapp");
    await page.getByLabel("Nom et prénom").fill("Nadia Manuelle");
    await page.getByLabel("Téléphone mobile").fill("12345");
    await page.getByLabel("Wilaya").selectOption("31");
    await page.getByLabel("Commune").fill("Oran");
    await page.getByRole("button", { name: "Enregistrer la commande" }).click();
    await expect(page.locator(".a-flash-error")).toContainText("Téléphone invalide");

    sql(`UPDATE "Product" SET "stockQuantity" = 30, "soldOut" = false WHERE slug = 'kit-portrait-50'`);
    const phone = uniquePhone();
    const number = await manualOrder(page, phone);
    await expect(page.getByRole("status")).toHaveText(`Commande ${number} enregistrée.`);
    await expect(page.locator(".a-status").first()).toHaveText("Confirmée");
    const kit = Number(sql(`SELECT p."amountMinor" FROM "Price" p JOIN "Product" k ON k.id = p."productId" JOIN "Market" m ON m.id = p."marketId" WHERE k.slug = 'kit-portrait-50' AND m.code = 'DZ'`));
    expect(sql(`SELECT source || '|' || "totalMinor" || '|' || "deliveryFeeMinor" FROM "Order" WHERE number = '${number}'`)).toBe(`instagram|${kit + 70000}|70000`);
    expect(sql(`SELECT "stockQuantity" FROM "Product" WHERE slug = 'kit-portrait-50'`)).toBe("29");
    expect(sql(`SELECT actor || '|' || (meta->>'source') FROM "AuditLog" WHERE action = 'order.created' AND target = '${number}'`)).toBe("admin|instagram");
    await page.goto(`/admin/commandes?q=${number}`);
    await expect(page.locator("tr", { hasText: number })).toContainText("Instagram");
    sql(`UPDATE "Product" SET "stockQuantity" = NULL WHERE slug = 'kit-portrait-50'`);
  });

  test("actions groupées et bons de préparation", async ({ page }) => {
    await login(page);
    const a = await manualOrder(page, uniquePhone(), { confirmed: false, source: "telephone" });
    const b = await manualOrder(page, uniquePhone(), { confirmed: false, source: "telephone" });
    await page.goto(`/admin/commandes?q=Nadia`);
    await page.getByLabel(`Choisir ${a}`).check();
    await page.getByLabel(`Choisir ${b}`).check();
    await page.getByLabel("Nouvel état des commandes cochées").selectOption("CONFIRMED");
    await page.getByRole("button", { name: "Appliquer" }).click();
    await expect(page.getByRole("status")).toHaveText("2 commande(s) passée(s) à « Confirmée ».");
    await expect(page).toHaveURL(/q=Nadia/);
    expect(sql(`SELECT string_agg(status::text, ',') FROM "Order" WHERE number IN ('${a}', '${b}')`)).toBe("CONFIRMED,CONFIRMED");

    await page.getByLabel(`Choisir ${a}`).check();
    await page.getByLabel(`Choisir ${b}`).check();
    const [print] = await Promise.all([page.waitForEvent("popup"), page.getByRole("button", { name: "Imprimer les bons de préparation" }).click()]);
    await expect(print.locator(".a-slip")).toHaveCount(2);
    await expect(print.locator(".a-slip").first()).toContainText("À encaisser à la livraison");
    await expect(print.locator(".a-slip").first()).toContainText("Nadia Manuelle");
  });

  test("pages de 50 commandes", async ({ page }) => {
    await login(page);
    const total = Number(sql(`SELECT count(*) FROM "Order"`));
    await page.goto("/admin/commandes");
    await expect(page.locator("tbody tr")).toHaveCount(Math.min(50, total));
    if (total > 50) {
      await expect(page.locator(".a-pager")).toContainText(`Page 1 sur ${Math.ceil(total / 50)}`);
      await page.getByRole("link", { name: "Plus anciennes →" }).click();
      await expect(page).toHaveURL(/page=2/);
    }
  });

  test("statistiques : wilayas, origines, coûts et marge ; alertes du tableau de bord", async ({ page }) => {
    await login(page);
    await page.goto("/admin/statistiques");
    await expect(page.getByRole("heading", { name: "Confirmation et retours par wilaya" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Origine des commandes" })).toBeVisible();
    // Montant invalide : refusé dans le navigateur (et par le serveur).
    await page.getByLabel(/Kit portrait/).fill("abc");
    expect(await page.getByLabel(/Kit portrait/).evaluate((el: HTMLInputElement) => el.validity.valid)).toBe(false);
    for (const input of await page.locator('input[name^="cost_"]').all()) await input.fill("1500");
    await page.getByRole("button", { name: "Enregistrer les coûts" }).click();
    await expect(page.getByRole("status")).toContainText("Coûts enregistrés");
    await expect(page.locator(".a-stats li", { hasText: "Marge estimée" })).toContainText("DA");

    sql(`UPDATE "Product" SET "stockQuantity" = 2, "soldOut" = false WHERE slug = 'kit-portrait-50'`);
    await page.goto("/admin");
    await expect(page.locator(".a-alert", { hasText: "Stock bas" })).toContainText("Il en reste 2.");
    sql(`UPDATE "Product" SET "stockQuantity" = NULL WHERE slug = 'kit-portrait-50'`);
    sql(`DELETE FROM "Setting" WHERE key = 'costs'`);
  });

  test("portrait du client : code relié à la commande, étape suivie", async ({ page }) => {
    await login(page);
    const number = await manualOrder(page, uniquePhone());
    const code = sql(`SELECT code FROM "ActivationCode" WHERE "orderItemId" IS NULL AND status = 'ACTIVE' AND "redeemedAt" IS NULL LIMIT 1`);
    test.skip(!code, "aucun code libre (créez un lot dans Codes d'activation)");
    await page.getByPlaceholder("XXXX-XXXX").fill("ABCD-1234");
    await page.getByRole("button", { name: "Relier le code" }).click();
    await expect(page.locator(".a-flash-error")).toContainText("Code d'activation invalide");
    await page.getByPlaceholder("XXXX-XXXX").fill(code.toLowerCase());
    await page.getByRole("button", { name: "Relier le code" }).click();
    await expect(page.getByRole("status")).toHaveText(`Code ${code} relié à la commande.`);
    await expect(page.locator("#o-portrait ~ ul, .a-list").first()).toContainText("Code pas encore utilisé");
    sql(`UPDATE "Order" SET status = 'DELIVERED' WHERE number = '${number}'`);
    await page.reload();
    await expect(page.getByRole("link", { name: "Demander un avis sur WhatsApp" })).toHaveAttribute("href", /wa\.me/);
    await page.goto("/admin/portraits");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Portraits des clients");
    sql(`UPDATE "ActivationCode" SET "orderItemId" = NULL WHERE code = '${code}'`);
  });

  test("double vérification du propriétaire : activation, connexion avec code, code de secours, désactivation", async ({ page }) => {
    sql(`DELETE FROM "Setting" WHERE key = 'ownerTotp'`);
    await login(page);
    await page.goto("/admin/securite");
    await page.getByRole("button", { name: "Activer la double vérification" }).click();
    await expect(page.locator(".a-qr svg")).toBeVisible();
    const secret = sql(`SELECT value->>'secret' FROM "Setting" WHERE key = 'ownerTotp'`);
    const now = () => totpAt(secret, Math.floor(Date.now() / 30_000));
    await page.getByLabel("Code à 6 chiffres de l'application").fill("000000" === now() ? "111111" : "000000");
    await page.getByRole("button", { name: "Activer la double vérification" }).click();
    await expect(page.locator(".a-flash-error")).toContainText("Code incorrect");
    await page.getByLabel("Code à 6 chiffres de l'application").fill(now());
    await page.getByRole("button", { name: "Activer la double vérification" }).click();
    const codes = await page.locator(".a-codes code").allTextContents();
    expect(codes).toHaveLength(8);
    expect(sql(`SELECT value::text FROM "Setting" WHERE key = 'ownerTotp'`)).not.toContain(codes[0]);

    // Connexion : mot de passe seul refusé, puis code de l'application, puis code de secours (une seule fois).
    await page.getByRole("button", { name: "Se déconnecter" }).click();
    await login(page, "", false);
    await expect(page.locator("#login-error")).toContainText("Code de vérification manquant ou incorrect");
    await login(page, now());
    await page.getByRole("button", { name: "Se déconnecter" }).click();
    await login(page, codes[0]);
    await page.getByRole("button", { name: "Se déconnecter" }).click();
    sql(`DELETE FROM "AuditLog" WHERE action IN ('admin.login_device', 'admin.login_failed')`);
    await login(page, codes[0], false);
    await expect(page.locator("#login-error")).toContainText("Code de vérification");

    await login(page, now());
    await page.goto("/admin/securite");
    await expect(page.getByText("Codes de secours restants")).toContainText("7");
    await page.locator("form", { hasText: "Désactiver" }).getByLabel("Code à 6 chiffres de l'application").fill(now());
    await page.getByRole("button", { name: "Désactiver la double vérification" }).click();
    await expect(page.getByRole("status")).toHaveText("Double vérification désactivée.");
    await page.goto("/admin/connexion");
    await expect(page).toHaveURL(/\/admin$/);
  });
});
