import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

for (const [accept, expected] of [
  ["fr-DZ", "fr"],
  ["ar-DZ", "ar"],
  ["en-GB", "en"],
  ["de-DE", "fr"],
] as const) {
  test(`la racine suit la langue du navigateur (${accept} -> ${expected})`, async ({ browser }) => {
    const context = await browser.newContext({ locale: accept });
    const page = await context.newPage();
    await page.goto("/");
    await expect(page).toHaveURL(new RegExp(`/${expected}$`));
    await context.close();
  });
}

for (const [locale, dir, title] of [
  ["fr", "ltr", "Le cadeau qu'on ne range pas au placard"],
  ["en", "ltr", "The gift that never ends up in a drawer"],
  ["ar", "rtl", "الهدية التي لا تُنسى في الخزانة"],
] as const) {
  test(`accueil ${locale} : langue, sens d'écriture, titre`, async ({ page }) => {
    await page.goto(`/${locale}`);
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await expect(page.locator("html")).toHaveAttribute("dir", dir);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
  });

  test(`accueil ${locale} : aucun défilement horizontal`, async ({ page }) => {
    await page.goto(`/${locale}`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test(`accueil ${locale} : accessibilité (axe, WCAG A/AA)`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/${locale}`);
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
  });
}

test("le sélecteur de langue garde la page", async ({ page }) => {
  await page.goto("/fr");
  await page.locator(".site-footer").getByRole("link", { name: /العربية/ }).click();
  await expect(page).toHaveURL(/\/ar$/);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
});

test("le portrait se tisse jusqu'au bout", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/fr");
  // Nombre de fils lu dans le portrait de démonstration (change si on régénère le portrait).
  const { lines } = JSON.parse(readFileSync("public/demo/portrait-demo.json", "utf-8")) as { lines: number };
  const n = String(lines).replace(/\B(?=(\d{3})+$)/g, "\\s?");
  await expect(page.locator(".plaque-status strong")).toHaveText(new RegExp(`${n} sur ${n}`));
  await expect(page.getByRole("button", { name: "Revoir le tissage" })).toBeVisible();
});

test("la FAQ s'ouvre au clavier", async ({ page }) => {
  await page.goto("/fr");
  const summary = page.getByText("Faut-il savoir dessiner ?");
  await summary.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Aucun geste artistique")).toBeVisible();
});

test("santé : base et moteur", async ({ request }) => {
  const res = await request.get("/api/health");
  expect(res.status()).toBe(200);
  expect(await res.json()).toMatchObject({ status: "ok", database: "ok", engine: { status: "ok" } });
});

test("la page interne du design est masquée par défaut", async ({ request }) => {
  const res = await request.get("/fr/design");
  expect(res.status()).toBe(404);
});

test("les blocs apparaissent au défilement", async ({ page }) => {
  await page.goto("/fr");
  const card = page.locator("#cadeaux .gift-grid > li").first();
  await card.scrollIntoViewIfNeeded();
  await expect(card).toHaveClass(/is-visible/);
  await expect(card).toHaveCSS("opacity", "1");
});

test("avec « réduire les animations », tout est visible sans défiler", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.goto("/fr");
  await expect(page.locator("#faq .faq-list")).toHaveCSS("opacity", "1");
  await expect(page.locator(".marquee-track").first()).toHaveCSS("animation-name", "none");
  await context.close();
});

for (const [locale, dir] of [["fr", "ltr"], ["en", "ltr"], ["ar", "rtl"]] as const) {
  test(`page du kit ${locale} : titre, sens, accessibilité`, async ({ page }) => {
    // Mouvement réduit : axe mesure les couleurs finales, pas un fondu en cours.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/${locale}/kit`);
    await expect(page.locator("html")).toHaveAttribute("dir", dir);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("#comment [role=tab]")).toHaveCount(6);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
  });
}

test("le carrousel « Comment ça marche » : onglets, clavier, avance seul, pause", async ({ page }) => {
  await page.goto("/fr");
  const how = page.locator("#comment");
  const tabs = how.getByRole("tab");
  await expect(tabs).toHaveCount(6);
  await how.scrollIntoViewIfNeeded();
  await page.mouse.move(0, 0);
  await expect(tabs.nth(0)).toHaveAttribute("aria-selected", "true");
  // Avance seul après 4 s.
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true", { timeout: 9000 });
  await tabs.nth(4).click();
  await expect(how.getByRole("tabpanel")).toContainText("Suivez la voix");
  await expect(how.locator(".steps-slide").nth(4)).toHaveAttribute("data-active", "true");
  await page.keyboard.press("ArrowRight");
  await expect(tabs.nth(5)).toBeFocused();
  await expect(how.getByRole("tabpanel")).toContainText("Accrochez-le");
  await page.keyboard.press("ArrowRight");
  await expect(tabs.nth(0)).toHaveAttribute("aria-selected", "true");
  await how.getByRole("button", { name: "Mettre le défilement en pause" }).click();
  await expect(how.locator(".steps")).toHaveAttribute("data-paused", "true");
  await expect(how.getByRole("button", { name: "Relancer le défilement" })).toHaveAttribute("aria-pressed", "true");
});

test("avec « réduire les animations », le carrousel avance quand même et reprend après un clic", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.goto("/fr");
  const how = page.locator("#comment");
  await how.scrollIntoViewIfNeeded();
  await how.getByRole("tab").nth(2).click();
  await page.mouse.move(0, 0);
  await expect(how.getByRole("tab").nth(3)).toHaveAttribute("aria-selected", "true", { timeout: 8000 });
  await expect(how.getByRole("button", { name: "Mettre le défilement en pause" })).toBeVisible();
  await context.close();
});

test("la galerie produit : flèches, vignettes en colonne (ordinateur), points (téléphone)", async ({ page, isMobile }) => {
  await page.goto("/fr/kit");
  const count = page.locator(".gallery-count");
  await expect(count).toHaveText("1 / 18");
  await page.getByRole("button", { name: "Visuel suivant" }).click();
  await expect(count).toHaveText("2 / 18");
  if (isMobile) {
    await expect(page.locator(".gallery-thumbs")).toBeHidden();
    await expect(page.locator(".gallery-dots span[data-on]")).toHaveCount(1);
  } else {
    const thumbs = page.locator(".gallery-thumbs button");
    // Colonne verticale à gauche de la grande image.
    const [a, b] = [await thumbs.nth(0).boundingBox(), await thumbs.nth(1).boundingBox()];
    expect(Math.round(a!.x)).toBe(Math.round(b!.x));
    expect(b!.y).toBeGreaterThan(a!.y);
    await thumbs.nth(4).click();
    await expect(count).toHaveText("5 / 18");
  }
  await page.getByRole("button", { name: "Visuel précédent" }).click();
  await expect(count).toHaveText(isMobile ? "1 / 18" : "4 / 18");
  // Les photos du kit sont légères : vignettes à part.
  await expect(page.locator(".gallery-track img").first()).toHaveAttribute("src", "/visuels/kit/bureau.webp");
});

test("souris posée dessus et « réduire les animations » : les carrousels avancent toutes les 4 s", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  // Étapes : la souris reste sur la grande image, l'étape suivante arrive quand même.
  await page.goto("/fr");
  const how = page.locator("#comment");
  await how.scrollIntoViewIfNeeded();
  await how.locator(".steps-stage").hover();
  const tabs = how.getByRole("tab");
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true", { timeout: 6000 });
  await expect(tabs.nth(2)).toHaveAttribute("aria-selected", "true", { timeout: 6000 });
  // Galerie : avance seule, un clic sur une vignette l'affiche puis elle repart 4 s après.
  await page.goto("/fr/kit");
  const count = page.locator(".gallery-count");
  await page.locator(".gallery-main").hover();
  await expect(count).toHaveText("2 / 18", { timeout: 6000 });
  await page.getByRole("button", { name: "Visuel suivant" }).click();
  await expect(count).toHaveText("3 / 18");
  await page.waitForTimeout(2500);
  await expect(count).toHaveText("3 / 18");
  await expect(count).toHaveText("4 / 18", { timeout: 4000 });
  // Seul le bouton pause l'arrête.
  await page.locator(".gallery-toggle").click();
  await expect(page.locator(".gallery-toggle")).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(5000);
  await expect(count).toHaveText("4 / 18");
  await context.close();
});

test("le bouton « Comment ça marche ? » mène à la page du kit", async ({ page }) => {
  await page.goto("/fr");
  await page.locator("#hero-actions").getByRole("link", { name: "Comment ça marche ?" }).click();
  await expect(page).toHaveURL(/\/fr\/kit$/);
});

test("accueil : grande carte vers la fiche du kit, sans les rubriques détaillées de la fiche", async ({ page }) => {
  await page.goto("/fr");
  // « Que contient le kit » et « Le générateur en ligne » sont sur la fiche du kit seulement.
  await expect(page.locator("#box-title, #app-title")).toHaveCount(0);
  const card = page.getByRole("link", { name: /Tout savoir sur le kit/ });
  await card.scrollIntoViewIfNeeded();
  await expect(card.locator("img")).toBeVisible();
  await expect(card.getByText("Voir le kit en détail")).toBeVisible();
  await card.click();
  await expect(page).toHaveURL(/\/fr\/kit$/);
});

test("le prix provisoire s'affiche et le bouton ajoute au panier", async ({ page }) => {
  await page.goto("/fr");
  const shop = page.locator("#acheter");
  await expect(shop.locator(".shop-price")).toHaveText(/4\s900\s?DA/);
  await expect(shop.locator(".shop-price-note")).toHaveText("Prix de lancement provisoire");
  await shop.getByRole("button", { name: "Ajouter au panier" }).click();
  await expect(page.getByRole("dialog", { name: /Panier/ })).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("link", { name: "Passer la commande" })).toHaveAttribute("href", "/fr/commander");
  await page.keyboard.press("Escape");
  await expect(page.locator(".gift-wide .gift-occasions li")).toHaveCount(5);
});

test("menu horizontal sur ordinateur, menu repliable sur téléphone", async ({ page, isMobile }) => {
  await page.goto("/fr");
  const bar = page.getByRole("navigation", { name: "Navigation principale" });
  if (isMobile) {
    await expect(bar).toBeHidden();
    await expect(page.getByRole("button", { name: "Ouvrir la navigation" })).toBeVisible();
  } else {
    await expect(bar.getByRole("link")).toHaveCount(8);
    for (const name of ["Livraison", "Contact", "Suivre ma commande"]) await expect(bar.getByRole("link", { name })).toBeVisible();
    await bar.getByRole("link", { name: "Le kit" }).click();
    await expect(page).toHaveURL(/\/fr\/kit$/);
  }
});

test("« J'ai un code » toujours visible en haut sur téléphone, dans le menu sur ordinateur", async ({ page, isMobile }) => {
  await page.goto("/fr");
  const code = page.locator(".header-code");
  if (isMobile) {
    await expect(code).toBeVisible();
    await expect(code).toBeInViewport();
    await page.evaluate(() => window.scrollTo({ top: 3000, behavior: "instant" }));
    await code.click();
    await expect(page).toHaveURL(/\/fr\/activer$/);
    // La page du code s'ouvre en haut, sur le champ de saisie, sans remontée lente
    // (avant : elle s'ouvrait en bas de page et remontait, en s'arrêtant parfois en route).
    await expect(page.getByRole("heading", { level: 1, name: "Entrez votre code" })).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await expect(page.locator("#code")).toBeInViewport();
  } else {
    await expect(code).toBeHidden();
    await expect(page.getByRole("navigation", { name: "Navigation principale" }).getByRole("link", { name: "J'ai un code" })).toBeVisible();
  }
});

for (const locale of ["fr", "en", "ar"] as const) {
  test(`en-tête ${locale} sur ordinateur : logo, menu et panier sur une seule ligne, visuel du kit sans défiler`, async ({ page, isMobile }) => {
    test.skip(isMobile, "ordinateur seulement");
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`/${locale}/kit`);
    const header = page.locator(".site-header");
    const logo = (await header.locator(".header-logo").boundingBox())!;
    const nav = (await header.locator(".header-nav").boundingBox())!;
    const cart = (await header.locator(".header-end").boundingBox())!;
    // Une seule ligne : le menu est entre le logo et le panier, à la même hauteur.
    for (const box of [nav, cart]) {
      expect(box.y).toBeLessThan(logo.y + logo.height);
      expect(box.y + box.height).toBeGreaterThan(logo.y);
    }
    // Logo au début de la ligne : à gauche, à droite en arabe.
    if (locale === "ar") expect(logo.x).toBeGreaterThan(nav.x + nav.width - 1);
    else expect(logo.x + logo.width).toBeLessThanOrEqual(nav.x + 1);
    expect((await header.boundingBox())!.height).toBeLessThan(90);
    await expect(page.locator(".gallery-main")).toBeInViewport({ ratio: 1 });
  });
}

test("sur ordinateur, les 5 écrans du générateur tiennent sur une ligne, sans commandes", async ({ page, isMobile }) => {
  test.skip(isMobile, "ordinateur seulement");
  await page.goto("/fr/kit");
  const carousel = page.locator("#generateur .auto-carousel");
  await expect(carousel.locator(".engine-card")).toHaveCount(5);
  await expect(carousel.locator(".auto-controls")).toBeHidden();
  const tops = await carousel.locator(".auto-item").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
});

test("premier écran : visuel, titre, prix et bouton visibles sans défiler", async ({ page, isMobile }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/fr");
  await expect(page.locator(".hero-price strong")).toHaveText("4 900 DA");
  await expect(page.locator("#hero-title")).toBeInViewport({ ratio: 1 });
  if (isMobile) {
    // Téléphone : le visuel animé d'abord (réduit), puis titre, prix et bouton dans le premier écran.
    // La barre du bas n'apparaît pas à l'arrivée (audit d'affichage) : elle doublerait le bouton.
    const media = (await page.locator(".hero-media").boundingBox())!;
    const title = (await page.locator("#hero-title").boundingBox())!;
    expect(media.y).toBeLessThan(title.y);
    await expect(page.locator(".hero-price")).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("link", { name: "Offrir le kit" }).first()).toBeInViewport({ ratio: 1 });
    const bar = page.locator(".sticky-bar");
    await expect(bar).toHaveAttribute("data-visible", "false");
    // Après le bouton du haut : la barre prend le relais.
    await page.evaluate(() => window.scrollTo(0, document.getElementById("hero-actions")!.getBoundingClientRect().bottom + window.scrollY + 200));
    await expect(bar).toHaveAttribute("data-visible", "true");
    await expect(bar.getByRole("link", { name: "Commander" })).toBeInViewport();
  } else {
    await expect(page.locator(".hero-price")).toBeInViewport();
    await expect(page.getByRole("link", { name: "Offrir le kit" }).first()).toBeInViewport();
  }
});

for (const locale of ["fr", "ar"] as const) {
  test(`taille du texte ${locale} : le site grossit, reste sans défilement horizontal, et le choix est gardé`, async ({ page }) => {
    await page.goto(`/${locale}`);
    const desktopMenu = page.locator(".header-end .text-menu");
    if (await desktopMenu.isVisible()) {
      await desktopMenu.locator("summary").click();
      await desktopMenu.locator('[data-text-size="150"]').click();
    } else {
      await page.locator('[aria-controls="nav-drawer"]').click();
      await page.locator('.text-size-row [data-text-size="150"]').click();
    }
    await expect.poll(() => page.evaluate(() => document.documentElement.style.fontSize)).toBe("150%");
    await page.reload();
    expect(await page.evaluate(() => document.documentElement.style.fontSize)).toBe("150%");
    for (const path of ["", "/kit", "/commander", "/guide/demo"]) {
      await page.goto(`/${locale}${path}`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, path || "/").toBeLessThanOrEqual(0);
    }
  });
}

for (const [locale, cta] of [
  ["fr", "Acheter maintenant"],
  ["en", "Buy now"],
  ["ar", "اشترِ الآن"],
] as const) {
  test(`ordinateur ${locale} : la barre « acheter » n'apparaît qu'après le bouton d'achat et disparaît quand il revient`, async ({ page, isMobile }) => {
    test.skip(isMobile, "ordinateur seulement");
    await page.emulateMedia({ reducedMotion: "reduce" });
    const bar = page.locator(".sticky-bar");

    // Accueil : bouton du haut visible -> pas de barre ; dépassé -> barre ; section d'achat -> cachée.
    await page.goto(`/${locale}`);
    await expect(page.locator("#hero-actions")).toBeInViewport();
    await expect(bar).toHaveAttribute("data-visible", "false");
    await page.evaluate(() => window.scrollTo(0, document.getElementById("hero-actions")!.getBoundingClientRect().bottom + window.scrollY + 200));
    await expect(bar).toHaveAttribute("data-visible", "true");
    await expect(bar.getByRole("link", { name: cta })).toBeInViewport();
    await page.locator("[data-add-to-cart]").scrollIntoViewIfNeeded();
    await expect(bar).toHaveAttribute("data-visible", "false");
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(bar).toHaveAttribute("data-visible", "false");

    // Page kit : cachée tant que « Ajouter au panier » est à l'écran, visible une fois dépassé.
    await page.goto(`/${locale}/kit`);
    const add = page.locator("[data-add-to-cart]");
    await add.scrollIntoViewIfNeeded();
    await expect(bar).toHaveAttribute("data-visible", "false");
    await page.locator("#kit-what-title").scrollIntoViewIfNeeded();
    await expect(add).not.toBeInViewport();
    await expect(bar).toHaveAttribute("data-visible", "true");
    await bar.getByRole("link", { name: cta }).click();
    await expect(page).toHaveURL(new RegExp(`/${locale}/commander`));
  });
}
