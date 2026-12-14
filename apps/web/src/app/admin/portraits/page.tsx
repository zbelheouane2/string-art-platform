import Link from "next/link";
import { requireAdmin } from "@/lib/admin/auth";
import { portraitStates } from "@/lib/admin/portraitData";
import { STAGE_FR, portraitStage, weavingPercent, type PortraitStage } from "@/lib/admin/portraitFollowUp";
import { db } from "@/lib/db";
import { AdminShell, dateFr } from "../AdminShell";

export const dynamic = "force-dynamic";

const STAGES: PortraitStage[] = ["activated", "chosen", "weaving", "finished"];

/** Portraits des clients (codes activés ces 90 derniers jours) : où en est chacun, et à qui demander un avis. */
export default async function PortraitsPage({ searchParams }: { searchParams: Promise<{ etape?: string }> }) {
  await requireAdmin("orders");
  const q = await searchParams;
  const filter = STAGES.includes(q.etape as PortraitStage) ? (q.etape as PortraitStage) : null;
  const all = await portraitStates({ since: new Date(Date.now() - 90 * 86_400_000) });
  const numbers = all.flatMap((p) => (p.orderNumber ? [p.orderNumber] : []));
  const reviewed = new Set(numbers.length ? (await db().customerReview.findMany({ where: { orderNumber: { in: numbers } }, select: { orderNumber: true } })).map((r) => r.orderNumber) : []);
  const rows = all.filter((p) => !filter || portraitStage(p) === filter);
  const count = (s: PortraitStage) => all.filter((p) => portraitStage(p) === s).length;
  return (
    <AdminShell title="Portraits des clients" current="/admin/portraits" lead="Codes activés ces 90 derniers jours. Reliez le code du colis dans la fiche commande pour savoir à qui demander un avis.">
      <ul className="a-stats">
        {STAGES.map((s) => (
          <li key={s}>
            <span>{STAGE_FR[s]}</span>
            <strong>{count(s)}</strong>
            <Link href={`/admin/portraits?etape=${s}`}>Voir</Link>
          </li>
        ))}
      </ul>
      {filter && (
        <p>
          <Link href="/admin/portraits">← Tous les portraits</Link>
        </p>
      )}
      {rows.length === 0 ? (
        <p className="a-muted">Aucun portrait sur la période.</p>
      ) : (
        <div className="a-table-wrap">
          <table className="a-table a-table-cards">
            <thead>
              <tr>
                <th>Code</th>
                <th>Activé le</th>
                <th>Étape</th>
                <th>Commande</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const stage = portraitStage(p);
                const pct = weavingPercent(p);
                return (
                  <tr key={p.code}>
                    <td data-label="Code">
                      <code>{p.code}</code>
                    </td>
                    <td data-label="Activé le">{dateFr(p.redeemedAt)}</td>
                    <td data-label="Étape">
                      {STAGE_FR[stage]}
                      {stage === "weaving" && pct !== null && ` (${pct} %)`}
                      {p.chosen?.guideDoneAt && <span className="a-muted"> · {dateFr(p.chosen.guideDoneAt)}</span>}
                    </td>
                    <td data-label="Commande">
                      {p.orderNumber ? (
                        <>
                          <Link href={`/admin/commandes/${p.orderNumber}`}>{p.orderNumber}</Link>
                          {stage === "finished" && !reviewed.has(p.orderNumber) && <span className="a-tag">Avis à demander</span>}
                          {reviewed.has(p.orderNumber) && <span className="a-tag">Avis reçu</span>}
                        </>
                      ) : (
                        <span className="a-muted">non reliée</span>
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
