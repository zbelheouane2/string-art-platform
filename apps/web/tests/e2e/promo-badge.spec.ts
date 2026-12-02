import "dotenv/config";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const PASSWORD = process.env.ADMIN_PASSWORD ?? "dev-admin-pass-123";

async function login(page: Page) {
  await page.goto("/admin/connexion");
  await page.getByLabel("Mot de passe").fill(PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

test.describe.serial("badge promo du site", () => {
  test.skip(({ isMobile }) => isMobile, "données partagées : un seul passage, le mobile est simulé dans le test");
  const code = `BADGE${Date.now().toString(36).toUpperCase()}`;

  test("annoncé depuis l'admin, détail accessible, code appliqué, fermeture mémorisée, retiré depuis l'admin", async ({ page, browser }) => {
    await login(page);
    await page.goto("/admin/promos");
    const create = page.locator("details", { hasText: "Créer un code" });
    if (!(await create.getAttribute("open"))) await create.locator("summary").click();
    await page.getByLabel("Code", { exact: true }).fill(code);
    await page.getByLabel("Valeur (% ou DA)").fill("15");
    await page.getByLabel(/Annoncer ce code sur le site/).check();
    await page.getByRole("button", { name: "Créer le code" }).click();
    await expect(page.locator("tr", { hasText: code })).toContainText("Affiché");

    // Bureau, français : fine bande en haut de page (dans le flux), détail avec le code.
    await page.goto("/fr");
    const open = page.locator(".promo-open");
    await expect(open).toContainText("-15 %");
    const ribbon = (await page.locator(".promo-badge").boundingBox())!;
    expect(ribbon.y).toBeLessThan(1);
    expect(ribbon.height).toBeLessThan(48);
    expect(await page.locator(".promo-badge").evaluate((e) => getComputedStyle(e).position)).not.toBe("fixed");
    await open.click();
    await expect(page.locator(".promo-code")).toHaveText(code);
    await page.waitForTimeout(400); // fin de l'animation d'ouverture (contraste mesuré sur l'état final)
    const a11y = await new AxeBuilder({ page }).include(".promo-badge").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(a11y.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ") + " " + n.failureSummary).join(" | ")}`)).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(page.locator(".promo-panel")).toHaveCount(0);

    // « J'en profite » : le code est déjà appliqué à la commande.
    await open.click();
    await page.locator(".promo-cta").click();
    await expect(page).toHaveURL(new RegExp(`/fr/commander\\?promo=${code}`));
    await expect(page.locator(".promo-applied")).toContainText(code);

    // Arabe sur téléphone : en haut de page, puis elle part avec le défilement (ne recouvre jamais le contenu).
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const m = await phone.newPage();
    await m.goto("/ar");
    await expect(m.locator(".promo-open")).toContainText("خصم 15%");
    expect((await m.locator(".promo-badge").boundingBox())!.y).toBeLessThan(1);
    await m.mouse.wheel(0, 1500);
    await expect(m.locator(".sticky-bar")).toHaveAttribute("data-visible", "true");
    await expect(m.locator(".promo-badge")).not.toBeInViewport();
    await m.evaluate(() => window.scrollTo(0, 0));
    // Croix : le badge ne revient pas, même après rechargement.
    await m.locator(".promo-close").click();
    await expect(m.locator(".promo-chip")).toHaveCount(0);
    await m.reload();
    await m.waitForTimeout(2000);
    await expect(m.locator(".promo-chip")).toHaveCount(0);
    await phone.close();

    // Retiré du site : plus de badge.
    await page.goto("/admin/promos");
    await page.locator("tr", { hasText: code }).getByRole("button", { name: "Retirer du site" }).click();
    await expect(page.getByRole("status")).toHaveText(`Code ${code} retiré du site.`);
    await page.goto("/fr");
    await page.waitForTimeout(2000);
    // Un autre code peut être annoncé (base partagée) : seul compte que celui-ci ait disparu.
    if (await page.locator(".promo-open").count()) {
      await page.locator(".promo-open").click();
      await expect(page.locator(".promo-code")).not.toHaveText(code);
    }
  });
});
