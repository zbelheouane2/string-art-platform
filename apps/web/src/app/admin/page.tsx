import Link from "next/link";
import { requireAdmin } from "@/lib/admin/auth";
import { db } from "@/lib/db";
import { can } from "@/lib/admin/permissions";
import { leadsToFollowUp } from "@/lib/leadOrders";
import { currentAlerts } from "@/lib/admin/alertsData";
import { AdminShell, Flash, STATUS_FR, da, dateFr } from "./AdminShell";

export const dynamic = "force-dynamic";

export default async function AdminHome({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const me = await requireAdmin();
  const q = await searchParams;
  const full = can(me.role, "stats");
  const since = new Date(Date.now() - 30 * 86_400_000);
  const [pending, month, revenue, promos, carriers, recent] = await Promise.all([
    db().order.count({ where: { status: "PENDING" } }),
    db().order.count({ where: { createdAt: { gte: since } } }),
    db().order.aggregate({ _sum: { totalMinor: true }, where: { createdAt: { gte: since }, status: { notIn: ["CANCELLED", "RETURNED"] } } }),
    db().promoCode.count({ where: { active: true } }),
    db().carrier.findMany({ where: { active: true }, select: { name: true } }),
    db().order.findMany({ orderBy: { createdAt: "desc" }, take: 5, select: { number: true, createdAt: true, totalMinor: true, status: true } }),
  ]);
  const [reviewsPending, soldOut, toShip, leads] = await Promise.all([
    db().customerReview.count({ where: { status: "PENDING" } }),
    db().product.count({ where: { soldOut: true, active: true, kind: { in: ["KIT", "ACCESSORY"] } } }),
    db().order.count({ where: { status: "CONFIRMED" } }),
    db().checkoutLead.count({ where: leadsToFollowUp() }),
  ]);
  // Alertes : l'employé ne voit que celles des rubriques auxquelles il a accès (stock, commandes).
  const alerts = (await currentAlerts()).filter((a) => full || a.path.startsWith("/admin/stock") || a.path.startsWith("/admin/commandes"));
  return (
    <AdminShell title="Tableau de bord" current="/admin">
      <Flash ok={q.ok} error={q.erreur} />
      {alerts.length > 0 && (
        <section className="a-alerts" aria-labelledby="alerts-title">
          <h2 id="alerts-title" className="visually-hidden">
            Alertes
          </h2>
          <ul>
            {alerts.map((a) => (
              <li key={a.key} className={`a-alert a-alert-${a.level}`}>
                <strong>{a.title}</strong> {a.body} <Link href={a.path}>Voir</Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <ul className="a-stats">
        <li>
          <span>À confirmer</span>
          <strong>{pending}</strong>
          <Link href="/admin/commandes?etat=PENDING">Voir</Link>
        </li>
        <li>
          <span>Confirmées, à expédier</span>
          <strong>{toShip}</strong>
          <Link href="/admin/commandes?etat=CONFIRMED">Voir</Link>
        </li>
        <li>
          <span>Commandes non terminées</span>
          <strong>{leads}</strong>
          <Link href="/admin/relances">Relancer</Link>
        </li>
        <li>
          <span>Avis à valider</span>
          <strong>{reviewsPending}</strong>
          <Link href="/admin/avis">Voir</Link>
        </li>
        <li>
          <span>Articles en rupture</span>
          <strong>{soldOut}</strong>
          <Link href="/admin/stock">Stock</Link>
        </li>
        {full && (
          <>
            <li>
              <span>Commandes (30 jours)</span>
              <strong>{month}</strong>
              <Link href="/admin/statistiques">Statistiques</Link>
            </li>
            <li>
              <span>Montant (30 jours)</span>
              <strong>{da(revenue._sum.totalMinor ?? 0)}</strong>
            </li>
            <li>
              <span>Codes promo actifs</span>
              <strong>{promos}</strong>
              <Link href="/admin/promos">Gérer</Link>
            </li>
            <li>
              <span>Livraison</span>
              <strong className="a-small">{carriers.map((c) => c.name).join(", ") || "aucune société active"}</strong>
              <Link href="/admin/livraison">Gérer</Link>
            </li>
          </>
        )}
      </ul>
      <h2>Dernières commandes</h2>
      <table className="a-table">
        <thead>
          <tr>
            <th>Numéro</th>
            <th>Date</th>
            <th>Total</th>
            <th>État</th>
          </tr>
        </thead>
        <tbody>
          {recent.map((o) => (
            <tr key={o.number}>
              <td>
                <Link href={`/admin/commandes?q=${o.number}`}>{o.number}</Link>
              </td>
              <td>{dateFr(o.createdAt)}</td>
              <td>{da(o.totalMinor)}</td>
              <td>{STATUS_FR[o.status]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </AdminShell>
  );
}
