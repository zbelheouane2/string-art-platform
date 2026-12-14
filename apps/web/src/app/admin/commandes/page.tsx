import Link from "next/link";
import { OWNER_UID, requireAdmin } from "@/lib/admin/auth";
import { can } from "@/lib/admin/permissions";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { wilayaName } from "@/config/wilayas";
import { riskForOrders } from "@/lib/admin/riskData";
import { AdminShell, Flash, STATUS_FR, da, dateFr } from "../AdminShell";
import { OrderActions } from "../_ui/OrderActions";
import { RiskBadge } from "../_ui/RiskBadge";
import { bulkStatusAction } from "../_actions/orders";
import { bulkCreateParcelsAction } from "../_actions/shipping";
import { getSetting } from "@/lib/settings";
import { providerFor } from "@/lib/shipping";
import { SOURCE_FR } from "@/lib/admin/sourceLabels";
import { EraseCustomer } from "../_ui/EraseCustomer";
import { isErasedAddress } from "@/lib/admin/erasure";

export const dynamic = "force-dynamic";

/** Recherche : numéro de commande, nom ou téléphone (client ou destinataire). */
function searchWhere(term: string): Prisma.OrderWhereInput {
  const digits = term.replace(/\D/g, "");
  return {
    OR: [
      { number: { contains: term.toUpperCase() } },
      { trackingNumber: { contains: term.replace(/\s+/g, "").toUpperCase() } },
      { customer: { fullName: { contains: term, mode: "insensitive" } } },
      { shippingAddress: { path: ["recipient", "fullName"], string_contains: term } },
      ...(digits.length >= 4 ? [{ customer: { phone: { contains: digits } } }, { shippingAddress: { path: ["recipient", "phone"], string_contains: digits } }] : []),
    ],
  };
}

type Address = { recipient?: { fullName?: string; phone?: string }; wilaya?: string; commune?: string; note?: string; gift?: { message?: string } | null };

const PER_PAGE = 50;

/** Commandes (50 par page), filtrables par état, avec actions groupées. Données personnelles visibles ici seulement. */
export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ etat?: string; q?: string; page?: string; ok?: string; erreur?: string }> }) {
  const me = await requireAdmin("orders");
  const carrierAccounts = await getSetting("carrierApi");
  const parcelsApi = Object.keys(carrierAccounts).some((c) => providerFor(c, carrierAccounts[c]));
  const q = await searchParams;
  const etat = q.etat && q.etat in STATUS_FR ? q.etat : undefined;
  const search = (q.q ?? "").trim().slice(0, 60);
  const where = { ...(etat ? { status: etat as never } : {}), ...(search ? searchWhere(search) : {}) };
  const total = await db().order.count({ where });
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  const pageNo = Math.min(pages, Math.max(1, Number.parseInt(q.page ?? "1", 10) || 1));
  const listUrl = (n: number) => {
    const p = new URLSearchParams({ ...(etat ? { etat } : {}), ...(search ? { q: search } : {}), ...(n > 1 ? { page: String(n) } : {}) }).toString();
    return `/admin/commandes${p ? `?${p}` : ""}`;
  };
  const orders = await db().order.findMany({
    where,
    orderBy: { createdAt: "desc" },
    skip: (pageNo - 1) * PER_PAGE,
    take: PER_PAGE,
    include: { customer: true, deliveryMethod: true, items: { include: { product: true } }, payments: { include: { paymentMethod: true } }, _count: { select: { notes: true } } },
  });
  const [carriers, risks] = await Promise.all([db().carrier.findMany(), riskForOrders(orders)]);
  const owner = me.uid === OWNER_UID;
  return (
    <AdminShell title="Commandes" current="/admin/commandes">
      <Flash ok={q.ok} error={q.erreur} />
      <div className="a-toolbar">
        <form className="a-inline" role="search">
          {etat && <input type="hidden" name="etat" value={etat} />}
          <label className="visually-hidden" htmlFor="order-search">
            Rechercher une commande
          </label>
          <input id="order-search" name="q" type="search" className="a-input" defaultValue={search} placeholder="Numéro, nom ou téléphone" />
          <button type="submit" className="a-btn a-btn-sm">
            Rechercher
          </button>
        </form>
        <Link className="a-btn a-btn-sm" href="/admin/commandes/nouvelle">
          Nouvelle commande
        </Link>
        {can(me.role, "ordersExport") && (
          <a className="a-btn a-btn-sm a-btn-ghost" href={`/admin/commandes/export.xlsx${etat ? `?etat=${etat}` : ""}`}>
            Exporter en Excel
          </a>
        )}
      </div>
      <nav className="a-filters" aria-label="Filtrer par état">
        <Link href="/admin/commandes" aria-current={!etat ? "page" : undefined}>
          Toutes
        </Link>
        {Object.entries(STATUS_FR).map(([k, v]) => (
          <Link key={k} href={`/admin/commandes?etat=${k}`} aria-current={etat === k ? "page" : undefined}>
            {v}
          </Link>
        ))}
      </nav>
      {orders.length === 0 ? (
        <p className="a-muted">Aucune commande.</p>
      ) : (
        <>
        <form id="bulk" action={bulkStatusAction} className="a-bulk" aria-label="Actions sur les commandes cochées">
          <input type="hidden" name="back" value={listUrl(pageNo)} />
          <span className="a-muted a-small">Commandes cochées :</span>
          <label className="visually-hidden" htmlFor="bulk-status">
            Nouvel état des commandes cochées
          </label>
          <select id="bulk-status" name="bulkStatus" className="a-input a-input-sm" defaultValue="">
            <option value="" disabled>
              Passer à…
            </option>
            {Object.entries(STATUS_FR).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <button type="submit" className="a-btn a-btn-sm">
            Appliquer
          </button>
          <button type="submit" className="a-btn a-btn-sm a-btn-ghost" formAction="/admin/commandes/imprimer" formMethod="get" formTarget="_blank">
            Imprimer les bons de préparation
          </button>
          {parcelsApi && (
            <button type="submit" className="a-btn a-btn-sm a-btn-ghost" formAction={bulkCreateParcelsAction}>
              Créer les colis (commandes confirmées)
            </button>
          )}
        </form>
        <div className="a-table-wrap">
          <table className="a-table a-table-cards">
            <thead>
              <tr>
                <th>
                  <span className="visually-hidden">Choisir</span>
                </th>
                <th>Commande</th>
                <th>Client</th>
                <th>Livraison</th>
                <th>Articles</th>
                <th>Total</th>
                <th>État</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => {
                const a = o.shippingAddress as Address;
                const carrier = carriers.find((c) => c.code === o.deliveryMethod?.provider);
                const risk = risks.get(o.number);
                return (
                  <tr key={o.id}>
                    <td className="a-pick">
                      <input type="checkbox" name="n" value={o.number} form="bulk" aria-label={`Choisir ${o.number}`} />
                    </td>
                    <td data-label="Commande">
                      <Link href={`/admin/commandes/${o.number}`} className="a-order-link">
                        <strong>{o.number}</strong>
                      </Link>
                      <br />
                      <span className="a-muted">{dateFr(o.createdAt)}</span>
                      {o.source !== "site" && <span className="a-tag">{SOURCE_FR[o.source] ?? o.source}</span>}
                      {risk && <RiskBadge risk={risk} />}
                      {o._count.notes > 0 && <span className="a-tag">{o._count.notes === 1 ? "1 note" : `${o._count.notes} notes`}</span>}
                    </td>
                    <td data-label="Client">
                      {a.recipient?.fullName}
                      <br />
                      <a href={`tel:${a.recipient?.phone}`}>{a.recipient?.phone}</a>
                      {a.gift && <span className="a-tag">Cadeau · acheteur {o.customer.fullName} {o.customer.phone}</span>}
                      {isErasedAddress(a) ? (
                        <span className="a-tag">Données effacées à la demande du client</span>
                      ) : (
                        owner && <EraseCustomer number={o.number} back="commandes" />
                      )}
                    </td>
                    <td data-label="Livraison">
                      {a.wilaya} - {wilayaName(a.wilaya ?? "", "fr")}, {a.commune}
                      <br />
                      <span className="a-muted">
                        {carrier?.name ?? o.deliveryMethod?.provider} · {o.deliveryMethod?.code.endsWith("_desk") ? "bureau" : "domicile"} · {o.deliveryFeeMinor === null ? "frais à confirmer" : da(o.deliveryFeeMinor)}
                      </span>
                      {a.note && <span className="a-tag">Note : {a.note}</span>}
                    </td>
                    <td data-label="Articles">
                      {o.items.map((i) => (
                        <div key={i.id}>
                          {i.quantity} × {(i.product.names as { fr: string }).fr}
                        </div>
                      ))}
                      {o.promoCode && (
                        <span className="a-tag">
                          {o.promoCode} : − {da(o.discountMinor)}
                        </span>
                      )}
                    </td>
                    <td data-label="Total">
                      <strong>{da(o.totalMinor)}</strong>
                    </td>
                    <td data-label="État">
                      <span className={`a-status a-status-${o.status.toLowerCase()}`}>{STATUS_FR[o.status]}</span>
                      <OrderActions order={o} carrier={carrier} back="/admin/commandes" />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {pages > 1 && (
          <nav className="a-pager" aria-label="Pages">
            {pageNo > 1 && <Link href={listUrl(pageNo - 1)}>← Plus récentes</Link>}
            <span className="a-muted">
              Page {pageNo} sur {pages} · {total} commandes
            </span>
            {pageNo < pages && <Link href={listUrl(pageNo + 1)}>Plus anciennes →</Link>}
          </nav>
        )}
        </>
      )}
    </AdminShell>
  );
}
