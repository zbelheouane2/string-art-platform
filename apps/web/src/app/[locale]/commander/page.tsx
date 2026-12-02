import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageShell } from "@/components/PageShell";
import { Reassurance } from "@/components/Reassurance";
import { brand } from "@/config/brand";
import { commerce } from "@/config/commerce";
import { kitOffer } from "@/config/catalog";
import { checkoutOptions } from "@/lib/orders";
import { OrderForm } from "./OrderForm";
import { normalizePromo } from "@/lib/promoRules";
import { TrackCheckout } from "@/components/Analytics";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "order" });
  return { title: `${t("title")} — ${brand.name}`, robots: { index: false } };
}

export default async function OrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ cadeau?: string; options?: string; promo?: string }>;
}) {
  const { locale } = await params;
  const query = await searchParams;
  const gift = query.cadeau === "1";
  setRequestLocale(locale);
  const t = await getTranslations("order");
  const all = kitOffer.orderingOpen ? await checkoutOptions() : null;
  // Kit en rupture de stock (admin) : la page affiche « commandes fermées ».
  const options = all && !all.soldOut ? all : null;
  return (
    <PageShell>
      <header className="flow-head">
        <h1>{t("title")}</h1>
      </header>
      {options && <TrackCheckout />}
      {options ? (
        <OrderForm
          price={options.price}
          rates={options.rates}
          delivery={options.delivery}
          carriers={options.carriers}
          payment={options.payment}
          maxQuantity={commerce.maxQuantity}
          giftDefault={gift}
          accessories={options.accessories}
          trust={<Reassurance />}
          promoDefault={normalizePromo(String(query.promo ?? "")) ?? undefined}
          optionsDefault={(query.options ?? "").split(",").filter((s) => options.accessories.some((a) => a.slug === s))}
        />
      ) : (
        <p className="form-card">{t("closed")}</p>
      )}
    </PageShell>
  );
}
