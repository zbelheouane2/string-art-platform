import Link from "next/link";
import { requireAdmin } from "@/lib/admin/auth";
import { computeDetailStats, computeStats } from "@/lib/admin/statsCalc";
import { SOURCE_FR } from "@/lib/admin/sourceLabels";
import { getSetting } from "@/lib/settings";
import { saveCostsAction } from "../_actions/catalog";
import { wilayaName } from "@/config/wilayas";
import { db } from "@/lib/db";
import { AdminShell, Flash, STATUS_FR, da } from "../AdminShell";

export const dynamic = "force-dynamic";

const PERIODS = [7, 30, 90, 365] as const;

/** Statistiques simples : ventes, panier moyen, jours, wilayas, articles, codes promo. */
export default async function StatsPage({ searchParams }: { searchParams: Promise<{ jours?: string; ok?: string; erreur?: string }> }) {
  await requireAdmin("stats");
  const sp = await searchParams;
  const j = Number(sp.jours);
  const days = (PERIODS as readonly number[]).includes(j) ? j : 30;
  const since = new Date(Date.now() - days * 86_400_000);
  const rows = await db().order.findMany({
    where: { createdAt: { gte: since } },
    select: { status: true, totalMinor: true, createdAt: true, promoCode: true, shippingAddress: true, source: true, deliveryFeeMinor: true, items: { select: { quantity: true, product: { select: { kind: true, names: true, slug: true } } } } },
  });
  const [costs, products, recovered] = await Promise.all([
    getSetting("costs"),
    db().product.findMany({ where: { active: true }, orderBy: { kind: "desc" }, select: { slug: true, names: true } }),
    // Relances WhatsApp devenues commandes sur la période.
    db().checkoutLead.findMany({ where: { status: "ORDERED", contactedAt: { not: null, gte: since }, orderNumber: { not: null } }, select: { orderNumber: true } }),
  ]);
  const recoveredOrders = recovered.length
    ? await db().order.findMany({ where: { number: { in: recovered.map((r) => r.orderNumber!) }, status: { notIn: ["CANCELLED", "RETURNED"] } }, select: { totalMinor: true } })
    : [];
  const x = computeDetailStats(
    rows.map((o) => ({
      status: o.status,
      totalMinor: o.totalMinor,
      wilaya: String((o.shippingAddress as { wilaya?: string }).wilaya ?? ""),
      source: o.source,
      feeMinor: o.deliveryFeeMinor,
      items: o.items.map((i) => ({ slug: i.product.slug, quantity: i.quantity })),
    })),
    costs,
  );
  const s = computeStats(
    rows.map((o) => ({
      status: o.status,
      totalMinor: o.totalMinor,
      createdAt: o.createdAt,
      promoCode: o.promoCode,
      wilaya: String((o.shippingAddress as { wilaya?: string }).wilaya ?? ""),
      items: o.items.map((i) => ({ kind: i.product.kind, name: (i.product.names as { fr: string }).fr, quantity: i.quantity })),
    })),
    days,
  );
  const max = Math.max(1, ...s.perDay.map((d) => d.orders));
  const ga = !!process.env.NEXT_PUBLIC_GA4_ID;
  return (
    <AdminShell title="Statistiques" current="/admin/statistiques" lead="Montants sans les commandes annulées ou retournées.">
      <Flash ok={sp.ok} error={sp.erreur} />
      <nav className="a-filters" aria-label="Période">
        {PERIODS.map((p) => (
          <Link key={p} href={`/admin/statistiques?jours=${p}`} aria-current={days === p ? "page" : undefined}>
            {p === 365 ? "12 mois" : `${p} jours`}
          </Link>
        ))}
      </nav>
      <ul className="a-stats">
        <li>
          <span>Commandes</span>
          <strong>{s.orders}</strong>
        </li>
        <li>
          <span>Chiffre d&apos;affaires</span>
          <strong>{da(s.revenue)}</strong>
        </li>
        <li>
          <span>Panier moyen</span>
          <strong>{da(s.average)}</strong>
        </li>
        <li>
          <span>Kits vendus</span>
          <strong>{s.kits}</strong>
        </li>
        <li>
          <span>Taux de confirmation</span>
          <strong>{s.confirmRate === null ? "—" : `${s.confirmRate} %`}</strong>
        </li>
      </ul>

      <section className="a-card">
        <h2>Commandes par jour</h2>
        <div className="a-bars" role="img" aria-label={`Commandes par jour sur ${days} jours, au plus ${max} par jour`}>
          {s.perDay.map((d) => (
            <span key={d.day} style={{ ["--h" as string]: `${(d.orders / max) * 100}%` }} title={`${d.day} : ${d.orders} commande(s), ${da(d.revenue)}`} />
          ))}
        </div>
        <p className="a-muted a-small">
          Du {s.perDay[0]?.day} au {s.perDay[s.perDay.length - 1]?.day} · survolez une barre pour le détail.
        </p>
      </section>

      <section className="a-card">
        <h2>Confirmation et retours par wilaya</h2>
        <p className="a-muted a-small">Confirmées : parmi les commandes traitées, celles qui n&apos;ont pas été annulées. Retours : parmi les colis partis, ceux revenus. Une wilaya avec beaucoup de retours mérite un appel de confirmation plus soigné.</p>
        {x.wilayas.length === 0 ? (
          <p className="a-muted">Rien sur la période.</p>
        ) : (
          <div className="a-table-wrap">
            <table className="a-table">
              <thead>
                <tr>
                  <th>Wilaya</th>
                  <th className="a-num">Commandes</th>
                  <th className="a-num">Confirmées</th>
                  <th className="a-num">Retours</th>
                </tr>
              </thead>
              <tbody>
                {x.wilayas.slice(0, 20).map((w) => (
                  <tr key={w.wilaya}>
                    <td>
                      {w.wilaya} - {wilayaName(w.wilaya, "fr") ?? ""}
                    </td>
                    <td className="a-num">{w.orders}</td>
                    <td className="a-num">{w.confirmRate === null ? "—" : `${w.confirmRate} %`}</td>
                    <td className={`a-num${(w.returnRate ?? 0) >= 20 ? " a-bad" : ""}`}>{w.returnRate === null ? "—" : `${w.returnRate} %`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ul className="a-stats">
        <li>
          <span>Ventes récupérées par les relances</span>
          <strong>{recoveredOrders.length}</strong>
          <span className="a-muted a-small">{da(recoveredOrders.reduce((s, o) => s + o.totalMinor, 0))}</span>
        </li>
        <li>
          <span>Ventes hors livraison</span>
          <strong>{da(x.salesMinor)}</strong>
        </li>
        <li>
          <span>Marge estimée</span>
          <strong>{x.marginMinor === null ? "—" : da(x.marginMinor)}</strong>
          {x.marginMinor === null && <span className="a-muted a-small">Renseignez les coûts ci-dessous</span>}
        </li>
      </ul>

      <div className="a-two">
        <StatTable title="Origine des commandes" rows={x.sources.map(([k, v]) => [SOURCE_FR[k] ?? k, `${v.orders} · ${da(v.revenue)}`])} />
        <StatTable title="Articles les plus commandés" rows={s.products.map(([k, v]) => [k, String(v)])} />
        <StatTable title="Wilayas" rows={s.byWilaya.map(([k, v]) => [`${k} - ${wilayaName(k, "fr") ?? ""}`, String(v)])} />
        <StatTable title="États des commandes" rows={s.byStatus.map(([k, v]) => [STATUS_FR[k] ?? k, String(v)])} />
        <StatTable title="Codes promo utilisés" rows={s.byPromo.map(([k, v]) => [k, String(v)])} />
      </div>

      <form action={saveCostsAction} className="a-card a-stack" aria-labelledby="costs-title">
        <h2 id="costs-title">Coût des articles (pour la marge)</h2>
        <p className="a-muted a-small">Ce que vous coûte chaque article (achat, fabrication, emballage), en dinars. Jamais affiché sur le site.</p>
        <div className="a-grid-2">
          {products.map((p) => (
            <label key={p.slug} className="a-field">
              <span>{(p.names as { fr?: string }).fr ?? p.slug}</span>
              <input name={`cost_${p.slug}`} className="a-input" inputMode="numeric" pattern="\d*" defaultValue={costs[p.slug] === undefined ? "" : String(costs[p.slug] / 100)} placeholder="ex. 1800" />
            </label>
          ))}
        </div>
        <div>
          <button type="submit" className="a-btn a-btn-sm">
            Enregistrer les coûts
          </button>
        </div>
      </form>

      <section className="a-card">
        <h2>Visites du site</h2>
        <p className="a-muted">
          {ga ? (
            <>
              Les visites sont mesurées par Google Analytics (avec l&apos;accord des visiteurs) :{" "}
              <a href="https://analytics.google.com/" target="_blank" rel="noopener noreferrer">
                ouvrir Google Analytics
              </a>
              .
            </>
          ) : (
            "La mesure des visites n'est pas encore activée (identifiant Google Analytics à ajouter sur le serveur : NEXT_PUBLIC_GA4_ID)."
          )}
        </p>
      </section>
    </AdminShell>
  );
}

function StatTable({ title, rows }: { title: string; rows: string[][] }) {
  return (
    <section className="a-card">
      <h2>{title}</h2>
      {rows.length === 0 ? (
        <p className="a-muted">Rien sur la période.</p>
      ) : (
        <table className="a-table">
          <tbody>
            {rows.map(([k, v]) => (
              <tr key={k}>
                <td>{k}</td>
                <td className="a-num">{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
