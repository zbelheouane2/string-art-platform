import "dotenv/config";
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";

/** Commandes non terminées (relance WhatsApp) et message de suivi des colis expédiés. */
const PASSWORD = process.env.ADMIN_PASSWORD ?? "dev-admin-pass-123";
const sql = (q: string) => execFileSync("psql", [process.env.DATABASE_URL!, "-qtAc", q]).toString().trim();

async function login(page: Page) {
  await page.goto("/admin/connexion");
  await page.getByLabel("Mot de passe").fill(PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

/** Numéro unique par passage (05 + 8 chiffres). */
const uniquePhone = () => `05${String(Date.now()).slice(-8)}`;

test.describe("commandes non terminées", () => {
  test.skip(({ isMobile }) => isMobile, "un seul passage suffit (données partagées)");
  test.describe.configure({ mode: "serial" });

  test("numéro tapé sans valider : fiche dans l'admin, relance WhatsApp, puis « C'est fait »", async ({ page }) => {
    const phone = uniquePhone();
    await page.goto("/fr/commander");
    await page.getByLabel("Nom et prénom").fill("Nadia Relance");
    await page.getByLabel("Téléphone mobile").fill(phone);
    await page.getByLabel("Wilaya", { exact: true }).selectOption("16");
    await expect.poll(() => sql(`SELECT "fullName" || '|' || wilaya || '|' || status FROM "CheckoutLead" WHERE phone = '${phone}'`), { timeout: 10_000 }).toBe("Nadia Relance|16|NEW");
    // Saisie récente : pas encore affichée (le client remplit peut-être encore).
    await login(page);
    await page.goto("/admin/relances");
    await expect(page.getByText(phone)).toHaveCount(0);
    sql(`UPDATE "CheckoutLead" SET "updatedAt" = now() - interval '1 hour' WHERE phone = '${phone}'`);
    await page.goto("/admin");
    await expect(page.locator(".a-stats li", { hasText: "Commandes non terminées" })).toBeVisible();
    await page.goto("/admin/relances");
    const row = page.locator("tr", { hasText: phone });
    await expect(row).toContainText("Nadia Relance");
    await expect(row).toContainText("16 - Alger");
    await expect(row).toContainText("1 × Kit portrait");
    const wa = await row.getByRole("link", { name: "Écrire sur WhatsApp" }).getAttribute("href");
    expect(wa).toContain(`https://wa.me/213${phone.slice(1)}?text=`);
    expect(decodeURIComponent(wa!.split("text=")[1])).toMatch(/^Bonjour Nadia,/);
    await row.getByRole("button", { name: "C'est fait" }).click();
    await expect(page.getByRole("status")).toHaveText("Marqué comme relancé.");
    await expect(page.getByText(phone)).toHaveCount(0);
    await page.getByRole("link", { name: /Déjà relancés/ }).click();
    await expect(page.locator("tr", { hasText: phone })).toContainText("Relancé le");
    sql(`DELETE FROM "CheckoutLead" WHERE phone = '${phone}'`);
  });

  test("commande finalement validée : la fiche passe en « devenue commande »", async ({ page }) => {
    const phone = uniquePhone();
    await page.goto("/fr/commander");
    await page.getByLabel("Nom et prénom").fill("Omar Revenu");
    await page.getByLabel("Téléphone mobile").fill(phone);
    await page.getByLabel("Wilaya", { exact: true }).selectOption("16");
    await page.getByLabel("Commune", { exact: true }).selectOption("Bab Ezzouar");
    await expect.poll(() => sql(`SELECT count(*) FROM "CheckoutLead" WHERE phone = '${phone}'`), { timeout: 10_000 }).toBe("1");
    await page.getByRole("button", { name: "Valider ma commande" }).click();
    await expect(page).toHaveURL(/\/fr\/commande\/DK-[0-9A-Z]{6}$/);
    const number = page.url().split("/").pop();
    expect(sql(`SELECT status || '|' || "orderNumber" FROM "CheckoutLead" WHERE phone = '${phone}'`)).toBe(`ORDERED|${number}`);
    sql(`DELETE FROM "CheckoutLead" WHERE phone = '${phone}'`);
  });

  test("robot (champ piège rempli) : rien n'est gardé", async ({ page }) => {
    const phone = uniquePhone();
    await page.goto("/fr/commander");
    await page.locator("#order-website").evaluate((el: HTMLInputElement) => (el.value = "spam"));
    await page.getByLabel("Nom et prénom").fill("Robot");
    await page.getByLabel("Téléphone mobile").fill(phone);
    await page.getByLabel("Wilaya", { exact: true }).selectOption("16");
    await page.waitForTimeout(2000);
    expect(sql(`SELECT count(*) FROM "CheckoutLead" WHERE phone = '${phone}'`)).toBe("0");
  });
});

test.describe("suivi des colis", () => {
  test.skip(({ isMobile }) => isMobile, "un seul passage suffit (données partagées)");

  test("commande expédiée : numéro de colis enregistré et message WhatsApp de suivi", async ({ page }) => {
    const phone = uniquePhone();
    await page.goto("/fr/commander");
    await page.getByLabel("Nom et prénom").fill("Lina Colis");
    await page.getByLabel("Téléphone mobile").fill(phone);
    await page.getByLabel("Wilaya", { exact: true }).selectOption("16");
    await page.getByLabel("Commune", { exact: true }).selectOption("Bab Ezzouar");
    await page.getByRole("button", { name: "Valider ma commande" }).click();
    await expect(page).toHaveURL(/\/fr\/commande\/DK-[0-9A-Z]{6}$/);
    const number = page.url().split("/").pop()!;
    const carrier = sql(`SELECT dm.provider FROM "Order" o JOIN "DeliveryMethod" dm ON dm.id = o."deliveryMethodId" WHERE o.number = '${number}'`);
    const before = sql(`SELECT coalesce("trackingUrl", '') FROM "Carrier" WHERE code = '${carrier}'`);

    await login(page);
    // Adresse de suivi réglée dans Livraison → société.
    await page.goto(`/admin/livraison/${carrier}`);
    await page.getByLabel("Page de suivi des colis (facultatif)").fill("https://suivi.exemple.dz/colis/{code}");
    await page.getByRole("button", { name: "Enregistrer" }).first().click();
    await expect(page.getByRole("status")).toHaveText("Société enregistrée.");

    sql(`UPDATE "Order" SET status = 'SHIPPED' WHERE number = '${number}'`);
    await page.goto(`/admin/commandes?q=${number}`);
    const row = page.locator("tr", { hasText: number });
    await row.getByLabel(`Numéro de colis de ${number}`).fill("yal 778899");
    await row.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.getByRole("status")).toHaveText(`Numéro de colis enregistré pour ${number}.`);
    await page.goto(`/admin/commandes?q=778899`);
    const href = await page.locator("tr", { hasText: number }).getByRole("link", { name: "Envoyer le suivi sur WhatsApp" }).getAttribute("href");
    expect(href).toContain(`https://wa.me/213${phone.slice(1)}?text=`);
    const text = decodeURIComponent(href!.split("text=")[1]);
    expect(text).toContain("Numéro de colis : YAL778899");
    expect(text).toContain("Suivre le colis : https://suivi.exemple.dz/colis/YAL778899");

    sql(`UPDATE "Carrier" SET "trackingUrl" = ${before ? `'${before}'` : "NULL"} WHERE code = '${carrier}'`);
  });
});
