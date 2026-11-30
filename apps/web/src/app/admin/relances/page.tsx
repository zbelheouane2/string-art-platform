import Link from "next/link";
import { requireAdmin } from "@/lib/admin/auth";
import { db } from "@/lib/db";
import { commerce } from "@/config/commerce";
import { wilayaName } from "@/config/wilayas";
import { leadsToFollowUp } from "@/lib/leadOrders";
import { parseCart, reminderLink } from "@/lib/leads";
import { setLeadStatusAction } from "../actions";
import { AdminShell, Flash, dateFr } from "../AdminShell";

export const dynamic = "force-dynamic";

const VIEWS = {
  arelancer: "À relancer",
  relances: "Déjà relancés",
  commandes: "Devenus commandes",
} as const;
type View = keyof typeof VIEWS;

/**
 * Commandes non terminées : le client a tapé son numéro mais n'a pas validé.
 * On le relance sur WhatsApp (message prérempli dans sa langue), puis on note
 * qu'il a été relancé. Les fiches s'effacent seules après 30 jours.
 */
export default async function LeadsPage({ searchParams }: { searchParams: Promise<{ vue?: string; ok?: string; erreur?: string }> }) {
  await requireAdmin("orders");
  const q = await searchParams;
  const view: View = q.vue && q.vue in VIEWS ? (q.vue as View) : "arelancer";
  const where =
    view === "arelancer" ? leadsToFollowUp() : view === "relances" ? { status: "CONTACTED" as const } : { status: "ORDERED" as const };
  const [leads, products, counts] = await Promise.all([
    db().checkoutLead.findMany({ where, orderBy: { updatedAt: "desc" }, take: 100 }),
    db().product.findMany({ select: { slug: true, names: true } }),
    Promise.all([
      db().checkoutLead.count({ where: leadsToFollowUp() }),
      db().checkoutLead.count({ where: { status: "CONTACTED" } }),
      db().checkoutLead.count({ where: { status: "ORDERED" } }),
    ]),
  ]);
  const nameOf = (slug: string) => (products.find((p) => p.slug === slug)?.names as { fr?: string } | undefined)?.fr ?? slug;
  const count: Record<View, number> = { arelancer: counts[0], relances: counts[1], commandes: counts[2] };
  return (
    <AdminShell
      title="Commandes non terminées"
      current="/admin/relances"
      lead={`Ces clients ont tapé leur numéro sur la page de commande, sans valider. Écrivez-leur sur WhatsApp, puis touchez « C'est fait ». Ils apparaissent ici ${commerce.leads.quietMinutes} minutes après leur dernière saisie et s'effacent seuls après ${commerce.leads.retentionDays} jours.`}
    >
      <Flash ok={q.ok} error={q.erreur} />
      <nav className="a-filters" aria-label="Choisir la liste">
        {(Object.keys(VIEWS) as View[]).map((k) => (
          <Link key={k} href={k === "arelancer" ? "/admin/relances" : `/admin/relances?vue=${k}`} aria-current={view === k ? "page" : undefined}>
            {VIEWS[k]} ({count[k]})
          </Link>
        ))}
      </nav>
      {leads.length === 0 ? (
        <p className="a-muted">{view === "arelancer" ? "Personne à relancer pour l'instant." : "Aucune fiche."}</p>
      ) : (
        <div className="a-table-wrap">
          <table className="a-table a-table-cards">
            <thead>
              <tr>
                <th>Client</th>
                <th>Wilaya</th>
                <th>Panier</th>
                <th>Dernière saisie</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {leads.map((l) => {
                const wa = reminderLink(l);
                return (
                  <tr key={l.id}>
                    <td data-label="Client">
                      {l.fullName || <span className="a-muted">Nom non saisi</span>}
                      <br />
                      <a href={`tel:${l.phone}`}>{l.phone}</a>
                      {l.gift && <span className="a-tag">Cadeau (acheteur)</span>}
                    </td>
                    <td data-label="Wilaya">
                      {l.wilaya ? `${l.wilaya} - ${wilayaName(l.wilaya, "fr")}` : <span className="a-muted">—</span>}
                      {l.commune && <>, {l.commune}</>}
                    </td>
                    <td data-label="Panier">
                      {parseCart(l.cart).map((c) => (
                        <div key={c.slug}>
                          {c.quantity} × {nameOf(c.slug)}
                        </div>
                      ))}
                    </td>
                    <td data-label="Dernière saisie">
                      {dateFr(l.updatedAt)}
                      {l.contactedAt && (
                        <span className="a-tag">
                          Relancé le {dateFr(l.contactedAt)}
                          {l.contactedBy ? ` (${l.contactedBy.replace(/^admin:?/, "") || "admin"})` : ""}
                        </span>
                      )}
                    </td>
                    <td data-label="Action">
                      {view === "commandes" ? (
                        l.orderNumber && (
                          <Link href={`/admin/commandes?q=${l.orderNumber}`}>
                            <strong>{l.orderNumber}</strong>
                          </Link>
                        )
                      ) : (
                        <div className="a-confirm">
                          {wa ? (
                            <a className="a-btn a-btn-sm a-btn-wa" href={wa} target="_blank" rel="noopener noreferrer">
                              Écrire sur WhatsApp
                            </a>
                          ) : (
                            <span className="a-muted">Numéro WhatsApp invalide</span>
                          )}
                          {view === "arelancer" && (
                            <form action={setLeadStatusAction}>
                              <input type="hidden" name="id" value={l.id} />
                              <input type="hidden" name="status" value="CONTACTED" />
                              <button type="submit" className="a-btn a-btn-sm">
                                C&apos;est fait
                              </button>
                            </form>
                          )}
                          <form action={setLeadStatusAction}>
                            <input type="hidden" name="id" value={l.id} />
                            <input type="hidden" name="status" value="DISMISSED" />
                            <input type="hidden" name="back" value={view === "relances" ? "CONTACTED" : ""} />
                            <button type="submit" className="a-btn a-btn-sm a-btn-ghost">
                              Retirer
                            </button>
                          </form>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </AdminShell>
  );
}
