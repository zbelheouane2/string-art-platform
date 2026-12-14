import Link from "next/link";
import { requireAdmin } from "@/lib/admin/auth";
import { isErasedAddress } from "@/lib/admin/erasure";
import { wilayaName } from "@/config/wilayas";
import { db } from "@/lib/db";
import { da, dateFr } from "../../AdminShell";
import { PrintButton } from "../../_ui/PrintButton";
import type { OrderAddress } from "../../_ui/OrderActions";

export const dynamic = "force-dynamic";

/** Bons de préparation des commandes cochées (une par page à l'impression) : quoi mettre dans le colis et combien encaisser. */
export default async function PrintPage({ searchParams }: { searchParams: Promise<{ n?: string | string[] }> }) {
  await requireAdmin("orders");
  const q = await searchParams;
  const numbers = [...new Set([q.n ?? []].flat())].filter((n) => /^DK-[0-9A-Z]{6}$/.test(n)).slice(0, 100);
  const orders = numbers.length
    ? await db().order.findMany({
        where: { number: { in: numbers } },
        orderBy: { createdAt: "asc" },
        include: { customer: true, deliveryMethod: true, items: { include: { product: true }, orderBy: { unitPriceMinor: "desc" } }, payments: { include: { paymentMethod: true } } },
      })
    : [];
  const carriers = await db().carrier.findMany();
  return (
    <main className="a-print">
      <div className="a-print-bar">
        <Link href="/admin/commandes">← Commandes</Link>
        <span>
          {orders.length} bon(s) de préparation
        </span>
        <PrintButton />
      </div>
      {orders.length === 0 && <p>Aucune commande choisie : cochez des commandes dans la liste, puis « Imprimer les bons de préparation ».</p>}
      {orders.map((o) => {
        const a = o.shippingAddress as OrderAddress;
        const carrier = carriers.find((c) => c.code === o.deliveryMethod?.provider);
        const cod = o.payments.some((p) => p.paymentMethod.code === "cod");
        return (
          <article key={o.id} className="a-slip">
            <header>
              <h1>{o.number}</h1>
              <p>{dateFr(o.createdAt)}</p>
            </header>
            {isErasedAddress(a) ? (
              <p>Données effacées à la demande du client</p>
            ) : (
              <dl className="a-dl">
                <dt>Destinataire</dt>
                <dd>{a.recipient?.fullName}</dd>
                <dt>Téléphone</dt>
                <dd dir="ltr">{a.recipient?.phone}</dd>
                <dt>Adresse</dt>
                <dd>
                  {a.wilaya} - {wilayaName(a.wilaya ?? "", "fr")}, {a.commune}
                </dd>
                <dt>Livraison</dt>
                <dd>
                  {carrier?.name ?? o.deliveryMethod?.provider} · {o.deliveryMethod?.code.endsWith("_desk") ? "bureau" : "domicile"}
                  {o.trackingNumber && <> · colis {o.trackingNumber}</>}
                </dd>
                {a.note && (
                  <>
                    <dt>Note</dt>
                    <dd>{a.note}</dd>
                  </>
                )}
                {a.gift?.message && (
                  <>
                    <dt>Message cadeau</dt>
                    <dd>{a.gift.message}</dd>
                  </>
                )}
              </dl>
            )}
            <table>
              <thead>
                <tr>
                  <th>À mettre dans le colis</th>
                  <th>Qté</th>
                  <th>Fait</th>
                </tr>
              </thead>
              <tbody>
                {o.items.map((i) => (
                  <tr key={i.id}>
                    <td>{(i.product.names as { fr?: string }).fr}</td>
                    <td>{i.quantity}</td>
                    <td>☐</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="a-slip-total">
              {cod ? "À encaisser à la livraison" : "Total"} : <strong>{da(o.totalMinor)}</strong>
              {o.deliveryFeeMinor === null && " (+ frais de livraison à confirmer)"}
            </p>
          </article>
        );
      })}
    </main>
  );
}
