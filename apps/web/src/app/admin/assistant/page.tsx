import { requireAdmin } from "@/lib/admin/auth";
import { can } from "@/lib/admin/permissions";
import { getSetting } from "@/lib/settings";
import { clearAssistantKeyAction, saveAssistantAction, testAssistantAction } from "../_actions/assistant";
import { AdminShell, Flash } from "../AdminShell";
import { AssistantChat } from "../_ui/AssistantChat";

export const dynamic = "force-dynamic";

/** Assistant (Claude) : questions sur les ventes, le stock, les wilayas et les promos. */
export default async function AssistantPage({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const me = await requireAdmin("stats");
  const q = await searchParams;
  const s = await getSetting("assistant");
  const admin = can(me.role, "settings");
  const ready = s.enabled && !!s.apiKey;
  return (
    <AdminShell title="Assistant" current="/admin/assistant" lead="Posez vos questions sur les ventes, le stock, les wilayas et les codes promo. L'assistant lit seulement des chiffres agrégés : aucun nom, téléphone ni adresse de client ne lui est envoyé, et il ne peut rien modifier.">
      <Flash ok={q.ok} error={q.erreur} />

      <section className="a-card">{ready ? <AssistantChat /> : <p className="a-muted">L&apos;assistant n&apos;est pas encore activé. Ajoutez une clé API ci-dessous pour l&apos;utiliser.</p>}</section>

      {admin && (
        <section className="a-card a-stack">
          <h2>Clé API</h2>
          <p className="a-muted">
            Créez une clé dans la console Anthropic (console.anthropic.com, rubrique API Keys) et rechargez quelques dollars de crédit : chaque question coûte en général quelques centimes de dollar. La clé est gardée dans la base, jamais réaffichée.
          </p>
          <p>
            État : {!s.apiKey ? <span className="a-pill">Pas de clé</span> : s.enabled ? <span className="a-pill a-pill-on">Actif</span> : <span className="a-pill">Clé enregistrée, pas activé</span>}
          </p>
          <form action={saveAssistantAction} className="a-grid">
            <label>
              Clé API Anthropic
              <input name="apiKey" type="password" className="a-input" dir="ltr" autoComplete="new-password" maxLength={300} placeholder={s.apiKey ? "enregistrée : laisser vide pour garder" : "sk-ant-…"} />
            </label>
            <label>
              Profondeur de réflexion
              <select name="effort" className="a-input" defaultValue={s.effort}>
                <option value="low">Rapide (moins cher)</option>
                <option value="medium">Normale</option>
                <option value="high">Approfondie (plus lent, plus cher)</option>
              </select>
            </label>
            <fieldset className="a-span a-checks">
              <legend>Utilisation</legend>
              <label>
                <input type="checkbox" name="enabled" defaultChecked={s.enabled} /> Assistant actif
              </label>
            </fieldset>
            <button type="submit" className="a-btn">
              Enregistrer
            </button>
          </form>
          {s.apiKey && (
            <div className="a-inline">
              <form action={testAssistantAction}>
                <button type="submit" className="a-btn a-btn-ghost">
                  Tester la clé
                </button>
              </form>
              <form action={clearAssistantKeyAction}>
                <button type="submit" className="a-btn a-btn-ghost a-btn-danger">
                  Effacer la clé
                </button>
              </form>
            </div>
          )}
        </section>
      )}
    </AdminShell>
  );
}
