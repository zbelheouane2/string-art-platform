import "dotenv/config";
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";

/** Effacement des données d'un client à sa demande (loi 18-07), depuis Commandes et depuis Clients. */
const PASSWORD = process.env.ADMIN_PASSWORD ?? "dev-admin-pass-123";
const sql = (q: string) => execFileSync("psql", [process.env.DATABASE_URL!, "-qtAc", q]).toString().trim();
const uniquePhone = () => `06${String(Date.now()).slice(-8)}`;

async function login(page: Page, login = "", password = PASSWORD) {
  await page.goto("/admin/connexion");
  if (login) await page.getByLabel("Identifiant").fill(login);
  await page.getByLabel("Mot de passe").fill(password);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

async function placeOrder(page: Page, name: string, phone: string): Promise<string> {
  await page.goto("/fr/commander");
  await page.getByLabel("Nom et prénom").fill(name);
  await page.getByLabel("Téléphone mobile").fill(phone);
  await page.getByLabel("Wilaya", { exact: true }).selectOption("16");
  await page.getByLabel("Commune", { exact: true }).selectOption("Bab Ezzouar");
  await expect.poll(() => sql(`SELECT count(*) FROM "CheckoutLead" WHERE phone = '${phone}'`), { timeout: 10_000 }).toBe("1");
  await page.getByRole("button", { name: "Valider ma commande" }).click();
  await expect(page).toHaveURL(/\/fr\/commande\/DK-[0-9A-Z]{6}$/);
  return page.url().split("/").pop()!;
}

async function erase(page: Page, row: ReturnType<Page["locator"]>) {
  await row.getByText("Effacer les données…").click();
  await row.getByLabel("Tapez EFFACER pour confirmer").fill("EFFACER");
  await row.getByRole("button", { name: "Effacer", exact: true }).click();
}

test.describe("effacement des données d'un client", () => {
  test.skip(({ isMobile }) => isMobile, "un seul passage suffit (données partagées)");
  test.describe.configure({ mode: "serial" });

  test("depuis Commandes : refusé tant que la commande n'est pas terminée, puis tout est effacé sauf les chiffres", async ({ page }) => {
    const phone = uniquePhone();
    const number = await placeOrder(page, "Sofia Effacement", phone);
    sql(`INSERT INTO "CustomerReview" (id, "orderNumber", name, rating, text) VALUES ('rv${Date.now()}', '${number}', 'Sofia', 5, 'Très beau portrait, merci')`);
    const total = sql(`SELECT "totalMinor" FROM "Order" WHERE number = '${number}'`);

    await login(page);
    await page.goto(`/admin/commandes?q=${number}`);
    await erase(page, page.locator("tr", { hasText: number }));
    await expect(page.locator(".a-flash-error")).toContainText(`la commande ${number} n'est pas terminée`);
    expect(sql(`SELECT "fullName" FROM "Customer" c JOIN "Order" o ON o."customerId" = c.id WHERE o.number = '${number}'`)).toBe("Sofia Effacement");

    sql(`UPDATE "Order" SET status = 'DELIVERED', "trackingNumber" = 'YAL123' WHERE number = '${number}'`);
    await page.goto(`/admin/commandes?q=${number}`);
    await erase(page, page.locator("tr", { hasText: number }));
    await expect(page.getByRole("status")).toContainText(`Données effacées pour la commande ${number}. Pensez à effacer aussi cette ligne dans la Google Sheet`);

    const row = sql(`SELECT c."fullName" || '|' || coalesce(c.phone, '') || '|' || o."shippingAddress"::text || '|' || coalesce(o."trackingNumber", '') || '|' || o."totalMinor" || '|' || o.status FROM "Order" o JOIN "Customer" c ON c.id = o."customerId" WHERE o.number = '${number}'`);
    expect(row).not.toContain("Sofia");
    expect(row).not.toContain(phone);
    expect(row).not.toContain("Bab Ezzouar");
    expect(row).not.toContain("YAL123");
    expect(row).toContain('"wilaya": "16"');
    expect(row).toMatch(new RegExp(`\\|${total}\\|DELIVERED$`));
    expect(sql(`SELECT count(*) FROM "CheckoutLead" WHERE phone = '${phone}'`)).toBe("0");
    expect(sql(`SELECT count(*) FROM "CustomerReview" WHERE "orderNumber" = '${number}'`)).toBe("0");
    expect(sql(`SELECT actor || '|' || target FROM "AuditLog" WHERE action = 'customer.erased' AND target = '${number}'`)).toBe(`admin|${number}`);

    await page.goto(`/admin/commandes?q=${number}`);
    const after = page.locator("tr", { hasText: number });
    await expect(after).toContainText("Données effacées à la demande du client");
    await expect(after.getByText("Effacer les données…")).toHaveCount(0);
    await page.goto(`/admin/clients?q=${phone}`);
    await expect(page.getByText("Aucun client.")).toBeVisible();
    await page.goto("/admin/journal");
    await expect(page.locator("tr", { hasText: "Données d'un client effacées" }).filter({ hasText: number })).toHaveCount(1);
  });

  test("depuis Clients : toutes les commandes du même numéro sont effacées", async ({ page }) => {
    const phone = uniquePhone();
    const first = await placeOrder(page, "Yacine Deux", phone);
    const second = await placeOrder(page, "Yacine Deux", phone);
    sql(`UPDATE "Order" SET status = 'DELIVERED' WHERE number IN ('${first}', '${second}')`);
    await login(page);
    await page.goto(`/admin/clients?q=${phone}`);
    const row = page.locator("tr", { hasText: phone });
    await expect(row).toContainText("2");
    await erase(page, row);
    await expect(page.getByRole("status")).toContainText("Données effacées pour les commandes");
    await expect(page.getByRole("status")).toContainText(first);
    await expect(page.getByRole("status")).toContainText(second);
    expect(sql(`SELECT count(*) FROM "Order" o JOIN "Customer" c ON c.id = o."customerId" WHERE o.number IN ('${first}', '${second}') AND c."fullName" = 'Client effacé' AND c.phone IS NULL`)).toBe("2");
    await expect(page.getByText(phone)).toHaveCount(0);
  });

  test("réservé au propriétaire : un employé ne voit pas le bouton", async ({ page }) => {
    const login_ = `eff${Date.now().toString(36)}`;
    await login(page);
    await page.goto("/admin/comptes");
    await page.getByLabel("Prénom et nom").fill("Employé Test");
    await page.getByLabel("Identifiant").fill(login_);
    await page.getByLabel(/^Mot de passe/).fill("employe-pass-123");
    await page.getByRole("button", { name: "Créer le compte" }).click();
    await expect(page.getByRole("status")).toContainText(`Compte « ${login_} » créé`);
    await page.getByRole("button", { name: "Se déconnecter" }).click();
    await login(page, login_, "employe-pass-123");
    await page.goto("/admin/commandes");
    await expect(page.locator("tr").nth(1)).toBeVisible();
    await expect(page.getByText("Effacer les données…")).toHaveCount(0);
    sql(`DELETE FROM "AdminUser" WHERE login = '${login_}'`);
  });
});
