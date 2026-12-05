/**
 * Attaque simulée : les tentatives les plus courantes d'un pirate contre le
 * site, rejouées à chaque passage des tests. Chaque test dit ce qui est tenté
 * et ce qui doit se passer. Nécessite la base (DATABASE_URL) et un site lancé
 * avec ADMIN_PASSWORD et SESSION_SECRET identiques à ceux des tests.
 */
import "dotenv/config";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

const PASSWORD = process.env.ADMIN_PASSWORD ?? "dev-admin-pass-123";
const sql = (q: string) => execFileSync("psql", [process.env.DATABASE_URL!, "-qtAc", q]).toString().trim();
/** Adresse IP de documentation, propre à chaque test (les limites sont comptées par appareil). */
const testIp = () => `198.51.100.${Math.floor(Math.random() * 250) + 1}`;
const fingerprint = (ip: string) => createHash("sha256").update(`${process.env.SESSION_SECRET ?? "dev"}:${ip}`).digest("hex").slice(0, 32);

async function fillOrder(page: Page, name: string, note = "") {
  await page.goto("/fr/commander");
  await page.getByLabel("Nom et prénom").fill(name);
  await page.getByLabel("Téléphone mobile").fill(`0662${String(Date.now()).slice(-6)}`);
  await page.getByLabel("Wilaya", { exact: true }).selectOption("16");
  await page.getByLabel("Commune", { exact: true }).selectOption("Bab Ezzouar");
  await page.getByLabel("Au bureau de livraison").check();
  // Note : champ replié dans le formulaire, rempli directement (un pirate n'a pas besoin de l'ouvrir).
  if (note) await page.locator('textarea[name="note"]').evaluate((el, v) => ((el as HTMLTextAreaElement).value = v), note);
}

test.describe("attaque simulée", () => {
  test.skip(({ isMobile }) => isMobile, "un seul passage suffit");

  test("fichiers sensibles introuvables depuis Internet", async ({ request }) => {
    for (const p of ["/.env", "/.env.local", "/.git/config", "/.git/HEAD", "/package.json", "/prisma/schema.prisma", "/next.config.ts", "/server.js", "/src/lib/db.ts", "/.next/BUILD_ID", "/media/..%2F..%2F.env"]) {
      const res = await request.get(p, { maxRedirects: 0 });
      expect([404, 307, 308], p).toContain(res.status());
      expect(await res.text(), p).not.toMatch(/DATABASE_URL|SESSION_SECRET|\[core\]|"dependencies"/);
    }
  });

  test("admin : rien sans connexion, cookie inventé refusé", async ({ request, browser }) => {
    for (const p of ["/admin", "/admin/commandes", "/admin/clients", "/admin/comptes", "/admin/journal"]) {
      const res = await request.get(p, { maxRedirects: 0 });
      expect(res.status(), p).toBe(307);
      expect(res.headers().location, p).toContain("/admin/connexion");
    }
    for (const p of ["/admin/commandes/export.xlsx", "/admin/clients/export.xlsx"]) expect((await request.get(p)).status(), p).toBe(401);
    // Jeton fabriqué à la main (rôle ADMIN, signature fausse) : refusé.
    const fake = Buffer.from(JSON.stringify({ uid: "owner", role: "ADMIN", v: 0, exp: Date.now() + 3_600_000 })).toString("base64url");
    const ctx = await browser.newContext();
    await ctx.addCookies([{ name: "dk_admin", value: `${fake}.signature-inventee`, url: test.info().project.use.baseURL ?? "http://localhost:3000" }]);
    const res = await ctx.request.get("/admin/commandes", { maxRedirects: 0 });
    expect(res.headers().location).toContain("/admin/connexion");
    expect((await ctx.request.get("/admin/commandes/export.xlsx")).status()).toBe(401);
    await ctx.close();
  });

  test("connexion admin : force brute bloquée, même avec le bon mot de passe ensuite", async ({ page }) => {
    const ip = testIp();
    await page.setExtraHTTPHeaders({ "x-forwarded-for": ip });
    await page.goto("/admin/connexion");
    for (let i = 0; i < 5; i++) {
      await page.getByLabel("Identifiant").fill(`pirate-${i}`);
      await page.getByLabel("Mot de passe").fill(`essai-${i}-motdepasse`);
      await Promise.all([page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/admin/connexion")), page.getByRole("button", { name: "Se connecter" }).click()]);
      await expect(page.getByText("Identifiant ou mot de passe incorrect.")).toBeVisible();
    }
    expect(Number(sql(`SELECT count(*) FROM "AuditLog" WHERE action = 'admin.login_device' AND target = '${fingerprint(ip)}'`))).toBe(5);
    await page.getByLabel("Identifiant").fill("");
    await page.getByLabel("Mot de passe").fill(PASSWORD);
    await page.getByRole("button", { name: "Se connecter" }).click();
    await expect(page.getByText("Trop d'essais. Réessayez dans 15 minutes.")).toBeVisible();
    await expect(page).toHaveURL(/\/admin\/connexion$/);
    sql(`DELETE FROM "AuditLog" WHERE action = 'admin.login_device' AND target = '${fingerprint(ip)}'`);
  });

  test("connexion admin : 10 essais envoyés en même temps, 5 au plus sont examinés", async ({ page }) => {
    const ip = testIp();
    await page.setExtraHTTPHeaders({ "x-forwarded-for": ip });
    await page.goto("/admin/connexion");
    // Les 10 formulaires partent ensemble depuis la page (même action serveur que le bouton).
    const contexts = await Promise.all(Array.from({ length: 10 }, (_, i) => page.context().newPage().then(async (p) => {
      await p.setExtraHTTPHeaders({ "x-forwarded-for": ip });
      await p.goto("/admin/connexion");
      await p.getByLabel("Identifiant").fill(`rafale-${i}`);
      await p.getByLabel("Mot de passe").fill(`essai-${i}-motdepasse`);
      return p;
    })));
    await Promise.all(contexts.map((p) => p.getByRole("button", { name: "Se connecter" }).click()));
    await Promise.all(contexts.map((p) => expect(p.getByText(/incorrect|Trop d'essais/)).toBeVisible()));
    const examined = Number(sql(`SELECT count(*) FROM "AuditLog" WHERE action = 'admin.login_failed' AND target LIKE 'rafale-%' AND "createdAt" > now() - interval '5 minutes'`));
    expect(examined).toBeLessThanOrEqual(5);
    sql(`DELETE FROM "AuditLog" WHERE (action = 'admin.login_device' AND target = '${fingerprint(ip)}') OR (action = 'admin.login_failed' AND target LIKE 'rafale-%')`);
    await Promise.all(contexts.map((p) => p.close()));
  });

  test("CSRF : un autre site ne peut pas appeler l'API du studio", async ({ request }) => {
    for (const p of ["/api/generations", "/api/generations/frame", "/api/generations/x/choose", "/api/generations/x/progress"]) {
      const evil = await request.post(p, { headers: { origin: "https://pirate.example", "sec-fetch-site": "cross-site" }, data: "{}" });
      expect(evil.status(), p).toBe(403);
      // Même site sans code ouvert : refus normal « pas de session ».
      expect((await request.post(p, { data: "{}" })).status(), p).toBe(401);
    }
  });

  test("injection SQL : suivi et activation répondent « format invalide », sans erreur serveur", async ({ page }) => {
    await page.setExtraHTTPHeaders({ "x-forwarded-for": testIp() });
    await page.goto("/fr/suivi");
    await page.getByLabel("Numéro de commande").fill("DK-' OR '1'='1");
    await page.getByLabel(/Téléphone/).fill("0661000000' OR 1=1 --");
    await page.getByRole("button", { name: /Suivre|Voir/ }).click();
    await expect(page.locator("main")).not.toContainText(/Application error|500|PrismaClient/);
    await expect(page.locator("main")).not.toContainText(/Confirmée|Expédiée|Livrée/);
    await page.goto("/fr/activer");
    await page.getByRole("textbox").first().fill("' OR 1=1 --");
    await page.getByRole("button").filter({ hasText: /Valider|Activer|Continuer/ }).first().click();
    await expect(page).toHaveURL(/\/fr\/activer/);
    await expect(page.locator("main")).not.toContainText(/Application error|PrismaClient/);
  });

  test("prix : un prix ou un total glissé dans le formulaire est ignoré", async ({ page }) => {
    await page.setExtraHTTPHeaders({ "x-forwarded-for": testIp() });
    await fillOrder(page, "Client Rusé");
    await page.locator("form").filter({ has: page.getByRole("button", { name: "Valider ma commande" }) }).evaluate((form) => {
      for (const [name, value] of [["price", "1"], ["totalMinor", "100"], ["amountMinor", "100"], ["deliveryFeeMinor", "0"], ["discountMinor", "999999"]]) {
        const input = document.createElement("input");
        input.type = "hidden";
        input.name = name;
        input.value = value;
        form.appendChild(input);
      }
    });
    await page.getByRole("button", { name: "Valider ma commande" }).click();
    await expect(page).toHaveURL(/\/fr\/commande\/DK-[0-9A-Z]{6}$/);
    const number = page.url().split("/").pop()!;
    const [total, fee, discount, kit] = sql(
      `SELECT o."totalMinor" || '|' || coalesce(o."deliveryFeeMinor", 0) || '|' || o."discountMinor" || '|' || pr."amountMinor" FROM "Order" o, "Price" pr JOIN "Product" p ON p.id = pr."productId" WHERE o.number = '${number}' AND p.slug = 'kit-portrait-50'`,
    ).split("|").map(Number);
    expect(discount).toBe(0);
    expect(total).toBe(kit + fee);
    expect(total).toBeGreaterThan(100);
  });

  test("XSS : du code glissé dans une commande s'affiche comme du texte dans l'admin", async ({ page }) => {
    let alerted = false;
    page.on("dialog", async (d) => {
      alerted = true;
      await d.dismiss();
    });
    await page.setExtraHTTPHeaders({ "x-forwarded-for": testIp() });
    const payload = `<img src=x onerror=alert(1)>`;
    await fillOrder(page, payload, `<script>alert("note")</script>`);
    await page.getByRole("button", { name: "Valider ma commande" }).click();
    await expect(page).toHaveURL(/\/fr\/commande\/DK-[0-9A-Z]{6}$/);
    const number = page.url().split("/").pop()!;
    await page.goto("/admin/connexion");
    await page.getByLabel("Mot de passe").fill(PASSWORD);
    await page.getByRole("button", { name: "Se connecter" }).click();
    await expect(page).toHaveURL(/\/admin$/);
    await page.goto(`/admin/commandes?q=${encodeURIComponent(number)}`);
    await expect(page.getByText(payload).first()).toBeVisible();
    expect(await page.locator('img[src="x"]').count()).toBe(0);
    expect(alerted).toBe(false);
  });

  test("lien de confirmation : il expire", async ({ page }) => {
    await page.setExtraHTTPHeaders({ "x-forwarded-for": testIp() });
    await fillOrder(page, "Client Ancien");
    await page.getByRole("button", { name: "Valider ma commande" }).click();
    await expect(page).toHaveURL(/\/fr\/commande\/DK-[0-9A-Z]{6}$/);
    const number = page.url().split("/").pop()!;
    sql(`UPDATE "Order" SET "createdAt" = now() - interval '4 days' WHERE number = '${number}'`);
    const res = await page.goto(`/fr/commande/${number}`);
    expect(res?.status()).toBe(404);
  });

  test("en-têtes de sécurité et pas de signature du serveur", async ({ request }) => {
    const h = (await request.get("/fr")).headers();
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(h["strict-transport-security"]).toContain("max-age=63072000");
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["x-powered-by"]).toBeUndefined();
  });
});
