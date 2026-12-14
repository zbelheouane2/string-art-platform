import "dotenv/config";
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";

/** Fiche commande (notes, modification, historique), score de risque, liste noire et notifications. */
const PASSWORD = process.env.ADMIN_PASSWORD ?? "dev-admin-pass-123";
const sql = (q: string) => execFileSync("psql", [process.env.DATABASE_URL!, "-qtAc", q]).toString().trim();
const uniquePhone = () => `07${String(Date.now()).slice(-8)}`;

async function login(page: Page) {
  await page.goto("/admin/connexion");
  await page.getByLabel("Mot de passe").fill(PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

async function placeOrder(page: Page, name: string, phone: string): Promise<string> {
  await page.goto("/fr/commander");
  await page.getByLabel("Nom et prénom").fill(name);
  await page.getByLabel("Téléphone mobile").fill(phone);
  await page.getByLabel("Wilaya", { exact: true }).selectOption("16");
  await page.getByLabel("Commune", { exact: true }).selectOption("Bab Ezzouar");
  await page.getByRole("button", { name: "Valider ma commande" }).click();
  await expect(page).toHaveURL(/\/fr\/commande\/DK-[0-9A-Z]{6}$/);
  return page.url().split("/").pop()!;
}

test.describe("fiche commande et risque", () => {
  test.skip(({ isMobile }) => isMobile, "un seul passage suffit (données partagées)");
  test.describe.configure({ mode: "serial" });

  test("fiche : note interne, correction des frais et de l'adresse, historique", async ({ page }) => {
    const phone = uniquePhone();
    const number = await placeOrder(page, "Yasmine Fiche", phone);
    await login(page);
    await page.goto(`/admin/commandes?q=${number}`);
    const row = page.locator("tr", { hasText: number });
    await expect(row.locator(".a-risk")).toHaveText("Risque faible");
    await row.getByRole("link", { name: number }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/commandes/${number}$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Commande ${number}`);
    await expect(page.getByRole("heading", { name: "Risque faible" })).toBeVisible();

    // Note interne : jamais le texte dans le journal.
    await page.getByLabel("Nouvelle note").fill("Client rappelé, rappeler demain <b>matin</b>");
    await page.getByRole("button", { name: "Ajouter la note" }).click();
    await expect(page.getByRole("status")).toHaveText("Note ajoutée.");
    await expect(page.locator(".a-note-body")).toHaveText("Client rappelé, rappeler demain <b>matin</b>");
    expect(sql(`SELECT meta::text FROM "AuditLog" WHERE action = 'order.note' AND target = '${number}'`)).not.toContain("rappelé");

    // Correction : frais connus, commune, quantité ; total recalculé.
    const kit = Number(sql(`SELECT i."unitPriceMinor" FROM "OrderItem" i JOIN "Order" o ON o.id = i."orderId" WHERE o.number = '${number}' ORDER BY i."unitPriceMinor" DESC LIMIT 1`));
    await page.getByText("Modifier la commande").click();
    await page.getByLabel("Frais de livraison (DA, vide si à confirmer)").fill("650");
    await page.getByLabel("Commune").fill("Hydra");
    await page.getByLabel("Téléphone").fill("06 12 34 56 7");
    await page.getByRole("button", { name: "Enregistrer les modifications" }).click();
    await expect(page.locator(".a-flash-error")).toContainText("Téléphone invalide");

    await page.getByText("Modifier la commande").click();
    await page.getByLabel("Frais de livraison (DA, vide si à confirmer)").fill("650");
    await page.getByLabel("Commune").fill("Hydra");
    await page.locator('input[name^="qty_"]').first().fill("2");
    await page.getByRole("button", { name: "Enregistrer les modifications" }).click();
    await expect(page.getByRole("status")).toContainText("Commande modifiée (commune, frais de livraison, quantités)");
    expect(sql(`SELECT "totalMinor" || '|' || "deliveryFeeMinor" FROM "Order" WHERE number = '${number}'`)).toBe(`${kit * 2 + 65000}|65000`);
    expect(sql(`SELECT p."amountMinor" FROM "Payment" p JOIN "Order" o ON o.id = p."orderId" WHERE o.number = '${number}'`)).toBe(String(kit * 2 + 65000));
    await expect(page.locator(".a-dl")).toContainText("Hydra");
    const edit = sql(`SELECT meta::text FROM "AuditLog" WHERE action = 'order.edit' AND target = '${number}'`);
    expect(edit).not.toContain("Hydra");

    // Historique : création, modification, confirmation (avec qui).
    await page.getByRole("button", { name: "Marquer confirmée" }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/commandes/${number}\\?ok=`));
    const history = page.locator(".a-history");
    await expect(history).toContainText("Nouvelle commande");
    await expect(history).toContainText("Commande modifiée commune, frais de livraison, quantités");
    await expect(history).toContainText("État de commande changé → Confirmée · Propriétaire");
    // Confirmée : les quantités ne se changent plus.
    await page.getByText("Modifier la commande").click();
    await expect(page.locator('input[name^="qty_"]')).toHaveCount(0);
  });

  test("risque : doublon en cours, puis liste noire en rouge", async ({ page }) => {
    const phone = uniquePhone();
    const first = await placeOrder(page, "Walid Risque", phone);
    const second = await placeOrder(page, "Walid Risque", phone);
    await login(page);
    await page.goto(`/admin/commandes/${second}`);
    await expect(page.getByRole("heading", { name: "Risque moyen" })).toBeVisible();
    await expect(page.locator(".a-reasons")).toContainText("Une autre commande en cours avec ce numéro");
    await expect(page.getByRole("link", { name: first })).toBeVisible();

    await page.getByText("Mettre ce numéro sur liste noire").click();
    await page.getByLabel(/Raison/).fill("Colis refusé deux fois");
    await page.getByRole("button", { name: "Mettre sur liste noire" }).click();
    await expect(page.getByRole("heading", { name: "Risque élevé" })).toBeVisible();
    await expect(page.locator(".a-reasons li").first()).toHaveText("Numéro sur la liste noire");
    // L'autre commande du même numéro est signalée aussi.
    await page.goto(`/admin/commandes?q=${first}`);
    await expect(page.locator("tr", { hasText: first }).locator(".a-risk")).toContainText("Risque élevé");

    await page.goto(`/admin/commandes/${second}`);
    await page.getByRole("button", { name: "Retirer de la liste noire" }).click();
    await expect(page.getByRole("status")).toHaveText("Numéro retiré de la liste noire.");
    expect(sql(`SELECT count(*) FROM "BlockedPhone" WHERE phone = '${phone}'`)).toBe("0");
  });

  test("commande inconnue : 404 ; fiche fermée sans connexion", async ({ page, request }) => {
    const res = await request.get("/admin/commandes/DK-ZZZZZZ", { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    await login(page);
    expect((await page.goto("/admin/commandes/DK-ZZZZZZ"))?.status()).toBe(404);
  });

  test("notifications : page, application installable et service worker", async ({ page, request }) => {
    const manifest = await request.get("/admin/manifest.webmanifest");
    expect(manifest.status()).toBe(200);
    expect(await manifest.json()).toMatchObject({ start_url: "/admin", scope: "/admin", display: "standalone" });
    const sw = await request.get("/admin/sw.js");
    expect(sw.headers()["service-worker-allowed"]).toBe("/admin");
    expect(await sw.text()).toContain("showNotification");

    await login(page);
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/admin/manifest.webmanifest");
    // Chromium sans écran répond toujours « refusé » : on simule un navigateur qui n'a pas encore demandé.
    await page.addInitScript(() => Object.defineProperty(Notification, "permission", { get: () => "default" }));
    await page.goto("/admin/notifications");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Notifications");
    await expect(page.getByRole("button", { name: "Activer les notifications sur cet appareil" })).toBeVisible();
    // Clés VAPID créées une fois, jamais affichées en clair (seule la clé publique sert au navigateur).
    expect(sql(`SELECT length(value->>'pushPublicKey') > 40 FROM "Setting" WHERE key = 'notifications'`)).toBe("t");
    expect(await page.content()).not.toContain(sql(`SELECT value->>'pushPrivateKey' FROM "Setting" WHERE key = 'notifications'`));

    // Telegram : jeton invalide refusé.
    await page.getByLabel(/Jeton du bot/).fill("pas-un-jeton");
    await page.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.locator(".a-flash-error")).toContainText("Jeton Telegram invalide");
    await page.getByLabel(/Jeton du bot/).fill("123456789:AAHabcdefghijklmnopqrstuvwxyz012345");
    await page.getByLabel("Identifiant de la discussion").fill("987654321");
    await page.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.getByRole("status")).toHaveText("Réglages des notifications enregistrés.");
    // Jeton jamais réaffiché en entier.
    expect(await page.content()).not.toContain("AAHabcdefghijklmnopqrstuvwxyz012345");
    await expect(page.getByText("enregistré : …2345")).toBeVisible();
    sql(`UPDATE "Setting" SET value = jsonb_set(jsonb_set(value, '{telegramToken}', '""'), '{telegramChatId}', '""') WHERE key = 'notifications'`);
  });
});
