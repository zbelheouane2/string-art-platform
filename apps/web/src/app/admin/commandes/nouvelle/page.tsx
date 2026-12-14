import { requireAdmin } from "@/lib/admin/auth";
import { MANUAL_SOURCES } from "@/lib/admin/manualOrder";
import { checkoutOptions } from "@/lib/orders";
import { WILAYAS } from "@/config/wilayas";
import { communesOf } from "@/config/communes";
import { AdminShell, da } from "../../AdminShell";
import { ManualOrderForm } from "../../_ui/ManualOrderForm";

export const dynamic = "force-dynamic";

/** Saisie d'une commande reçue hors du site : elle entre dans le stock, les statistiques et la Google Sheet. */
export default async function NewOrderPage() {
  await requireAdmin("orders");
  const options = await checkoutOptions();
  return (
    <AdminShell title="Nouvelle commande" current="/admin/commandes" lead="Pour une commande reçue par WhatsApp, Instagram, téléphone… Mêmes prix et tarifs de livraison que le site, paiement à la livraison.">
      {!options ? (
        <p className="a-flash a-flash-error">Vente fermée : le kit n&apos;a pas de prix ou aucun mode de livraison n&apos;est actif.</p>
      ) : (
        <ManualOrderForm
          kit={{ name: options.product.names.fr ?? "Kit", price: da(options.price.amountMinor), priceMinor: options.price.amountMinor, soldOut: options.soldOut }}
          accessories={options.accessories.map((a) => ({ slug: a.slug, name: a.names.fr, price: da(a.price.amountMinor), priceMinor: a.price.amountMinor }))}
          modes={options.delivery.map((code) => {
            const c = options.carriers.find((x) => x.home === code || x.desk === code);
            return { code, label: `${c?.name ?? code} · ${code.endsWith("_desk") ? "bureau" : "domicile"}` };
          })}
          rates={options.rates}
          wilayas={WILAYAS.map((w) => ({ code: w.code, name: w.fr, communes: communesOf(w.code).map(([fr]) => fr) }))}
          sources={Object.entries(MANUAL_SOURCES).map(([value, label]) => ({ value, label }))}
        />
      )}
    </AdminShell>
  );
}
