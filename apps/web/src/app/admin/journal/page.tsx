import Link from "next/link";
import { requireAdmin } from "@/lib/admin/auth";
import { db } from "@/lib/db";
import { ACTION_FR, who } from "@/lib/admin/auditLabels";
import { AdminShell, dateFr } from "../AdminShell";

export const dynamic = "force-dynamic";



/** Journal : qui a fait quoi et quand (sans données personnelles). */
export default async function JournalPage({ searchParams }: { searchParams: Promise<{ qui?: string }> }) {
  await requireAdmin("journal");
  const qui = (await searchParams).qui;
  const [entries, actors] = await Promise.all([
    db().auditLog.findMany({
      where: { action: { notIn: ["order.track.miss", "code.failed", "code.opened", "admin.login_device", "promo.check.miss", "portrait.frame"] }, ...(qui ? { actor: qui } : {}) },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    db().auditLog.findMany({ where: { actor: { startsWith: "admin" } }, distinct: ["actor"], select: { actor: true } }),
  ]);
  return (
    <AdminShell title="Journal" current="/admin/journal" lead="Les 200 dernières opérations importantes, pour savoir qui a changé quoi.">
      <nav className="a-filters" aria-label="Filtrer par personne">
        <Link href="/admin/journal" aria-current={!qui ? "page" : undefined}>
          Tout
        </Link>
        {actors.map((a) => (
          <Link key={a.actor} href={`/admin/journal?qui=${encodeURIComponent(a.actor)}`} aria-current={qui === a.actor ? "page" : undefined}>
            {who(a.actor)}
          </Link>
        ))}
      </nav>
      <div className="a-table-wrap">
        <table className="a-table a-table-cards">
          <thead>
            <tr>
              <th>Date</th>
              <th>Qui</th>
              <th>Opération</th>
              <th>Sur</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.id}>
                <td data-label="Date">{dateFr(e.createdAt)}</td>
                <td data-label="Qui">{who(e.actor)}</td>
                <td data-label="Opération">{ACTION_FR[e.action] ?? e.action}</td>
                <td data-label="Sur">
                  <code className="a-small">{e.target}</code>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AdminShell>
  );
}
