import { TEXT_SIZE_BOOT } from "@/lib/textSize";
import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { Alexandria, DM_Sans, DM_Serif_Display, Noto_Naskh_Arabic } from "next/font/google";
import { NextIntlClientProvider, hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { brand } from "@/config/brand";
import { site } from "@/config/site";
import { Analytics } from "@/components/Analytics";
import { CartProvider } from "@/components/Cart";
import { PromoBadge } from "@/components/PromoBadge";
import { publicPromo } from "@/lib/promo";
import { shopCatalog } from "@/lib/shop";
import { direction, routing } from "@/i18n/routing";
import "@/styles/globals.css";
import "@/styles/info.css";

const dmSerif = DM_Serif_Display({
  weight: "400",
  style: ["normal", "italic"],
  subsets: ["latin"],
  variable: "--font-dm-serif",
  display: "swap",
});
const dmSans = DM_Sans({ subsets: ["latin"], variable: "--font-dm-sans", display: "swap" });
const naskh = Noto_Naskh_Arabic({ weight: ["500", "600"], subsets: ["arabic"], variable: "--font-naskh", display: "swap" });
const alexandria = Alexandria({ subsets: ["arabic", "latin"], variable: "--font-alexandria", display: "swap" });

/**
 * Toutes les pages relisent le prix en base à chaque visite (en-tête, panier,
 * fiche produit). Sans cela, les pages construites pendant la mise en ligne
 * (base inaccessible à ce moment) gardaient le prix de secours de la
 * configuration (4 900 DA) au lieu du prix saisi dans l'admin.
 */
export const dynamic = "force-dynamic";

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "meta" });
  // Valeurs par défaut (pages non indexées comprises) ; les pages publiques les précisent avec pageMetadata().
  return {
    metadataBase: new URL(site.url),
    title: t("title", { brand: brand.name }),
    description: t("description"),
    applicationName: brand.name,
    openGraph: { type: "website", siteName: brand.name, locale: site.ogLocales[locale] ?? locale, images: [site.ogImage] },
    twitter: { card: "summary_large_image" },
  };
}

export const viewport: Viewport = { themeColor: "#2a1f1a" };

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const [catalog, promo] = await Promise.all([shopCatalog(), publicPromo()]);
  const fonts = [dmSerif, dmSans, naskh, alexandria].map((f) => f.variable).join(" ");
  return (
    // data-scroll-behavior : Next coupe le défilement doux pendant un changement de page.
    // Sans lui, la nouvelle page s'ouvrait au niveau de défilement de la précédente puis
    // remontait lentement ; sur téléphone, la remontée s'arrêtait en route (bas de page).
    <html lang={locale} dir={direction(locale)} className={fonts} data-scroll-behavior="smooth" suppressHydrationWarning>
      <body>
        {/* Active les animations d'apparition seulement si JavaScript tourne (évite le contenu invisible). */}
        <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js');" + TEXT_SIZE_BOOT }} />
        <NextIntlClientProvider>
          <CartProvider catalog={catalog}>
            {promo && <PromoBadge promo={promo} orderingOpen={catalog?.orderingOpen ?? false} />}
            {children}
            <Analytics />
          </CartProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
