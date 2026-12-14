import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin/auth";
import { db } from "@/lib/db";
import { currentRates } from "@/lib/shipping/saveRates";
import { WILAYAS } from "@/config/wilayas";
import { saveRatesTableAction, updateCarrierAction } from "../../actions";
import { AdminShell, Flash, dateFr } from "../../AdminShell";
import { RateImport } from "./RateImport";
import { getSetting } from "@/lib/settings";
import { CARRIER_ADAPTERS } from "@/lib/shipping";
import { clearCarrierApiAction, saveCarrierApiAction, testCarrierApiAction } from "../../_actions/shipping";

export const dynamic = "force-dynamic";

export default async function CarrierPage({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  await requireAdmin("delivery");
  const { code } = await params;
  const q = await searchParams;
  const carrier = await db().carrier.findUnique({ where: { code } });
  if (!carrier) notFound();
  const methods = await db().deliveryMethod.findMany({ where: { provider: code } });
  const home = methods.find((m) => m.code.endsWith("_home"))?.active ?? false;
  const desk = methods.find((m) => m.code.endsWith("_desk"))?.active ?? false;
  const rates = await currentRates(db(), code);
  const adapter = CARRIER_ADAPTERS[code];
  const account = adapter ? (await getSetting("carrierApi"))[code] : undefined;
  const filled = [...rates.values()].filter((r) => r.home !== null || r.desk !== null).length;
  return (
    <AdminShell title={carrier.name} current="/admin/livraison">
      <p>
        <Link href="/admin/livraison">← Toutes les sociétés</Link>
      </p>
      <Flash ok={q.ok} error={q.erreur} />

      <section className="a-card">
        <h2>Réglages</h2>
        <form action={updateCarrierAction} className="a-grid">
          <input type="hidden" name="code" value={carrier.code} />
          <label>
            Nom affiché
            <input name="name" className="a-input" defaultValue={carrier.name} maxLength={60} />
          </label>
          <label>
            Logo (facultatif)
            <input name="logoUrl" className="a-input" defaultValue={carrier.logoUrl ?? ""} />
          </label>
          <label className="a-span">
            Page de suivi des colis (facultatif)
            <input name="trackingUrl" className="a-input" inputMode="url" dir="ltr" defaultValue={carrier.trackingUrl ?? ""} placeholder="https://…/suivi/{code}" />
            <small className="a-muted">Copiez l&apos;adresse de la page de suivi de la société. Écrivez {"{code}"} à l&apos;endroit du numéro de colis : il sera remplacé dans le message WhatsApp de suivi.</small>
          </label>
          <fieldset className="a-span a-checks">
            <legend>Proposée aux clients</legend>
            <label>
              <input type="checkbox" name="active" defaultChecked={carrier.active} /> Société active
            </label>
            <label>
              <input type="checkbox" name="home" defaultChecked={home} /> Livraison à domicile
            </label>
            <label>
              <input type="checkbox" name="desk" defaultChecked={desk} /> Retrait au bureau
            </label>
          </fieldset>
          <button type="submit" className="a-btn">
            Enregistrer les réglages
          </button>
        </form>
      </section>

      {adapter && (
        <section className="a-card" id="api">
          <h2>Compte API (création automatique des colis)</h2>
          <p className="a-muted">
            Quand votre compte marchand {adapter.label} est ouvert, copiez ici les identifiants API donnés dans votre espace {adapter.label}. Les colis des commandes confirmées se créeront alors depuis l&apos;admin (bouton « Créer le colis »), et l&apos;état « Livrée » ou « Retournée » se mettra à jour tout seul.
            Retrait au bureau : à créer à la main chez la société pour l&apos;instant (choix du bureau).
          </p>
          <p>
            État :{" "}
            {!account?.apiId ? (
              <span className="a-pill">Pas encore de compte</span>
            ) : account.enabled ? (
              <span className="a-pill a-pill-on">Actif</span>
            ) : (
              <span className="a-pill">Enregistré, pas activé</span>
            )}
            {account?.lastTestAt && (
              <>
                {" "}
                · dernier test : {account.lastTestOk ? "réussi" : "échoué"} ({dateFr(new Date(account.lastTestAt))})
              </>
            )}
            {account?.lastSyncAt && <> · suivi des colis mis à jour : {dateFr(new Date(account.lastSyncAt))}</>}
          </p>
          <form action={saveCarrierApiAction} className="a-grid">
            <input type="hidden" name="code" value={carrier.code} />
            <label>
              {adapter.idLabel}
              <input name="apiId" className="a-input" dir="ltr" autoComplete="off" maxLength={200} placeholder={account?.apiId ? `enregistré (…${account.apiId.slice(-4)}) : laisser vide pour garder` : ""} />
            </label>
            <label>
              {adapter.tokenLabel}
              <input name="apiToken" type="password" className="a-input" dir="ltr" autoComplete="new-password" maxLength={400} placeholder={account?.apiToken ? "enregistrée : laisser vide pour garder" : ""} />
            </label>
            <label>
              Wilaya de départ des colis
              <select name="fromWilaya" className="a-input" defaultValue={account?.fromWilaya ?? ""}>
                <option value="">Choisir…</option>
                {WILAYAS.map((w) => (
                  <option key={w.code} value={w.code}>
                    {w.code} - {w.fr}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="a-span a-checks">
              <legend>Utilisation</legend>
              <label>
                <input type="checkbox" name="enabled" defaultChecked={account?.enabled ?? false} /> Créer les colis par l&apos;API
              </label>
            </fieldset>
            <button type="submit" className="a-btn">
              Enregistrer le compte
            </button>
          </form>
          {account?.apiId && (
            <div className="a-inline" style={{ marginTop: "0.75rem" }}>
              <form action={testCarrierApiAction}>
                <input type="hidden" name="code" value={carrier.code} />
                <button type="submit" className="a-btn a-btn-ghost">
                  Tester la connexion
                </button>
              </form>
              <form action={clearCarrierApiAction}>
                <input type="hidden" name="code" value={carrier.code} />
                <button type="submit" className="a-btn a-btn-ghost a-btn-danger">
                  Effacer les identifiants
                </button>
              </form>
            </div>
          )}
        </section>
      )}

      <section className="a-card">
        <h2>Importer un fichier de tarifs</h2>
        <p className="a-muted">
          Quand {carrier.name} change ses prix : envoyez son fichier Excel (.xlsx) ou CSV avec trois colonnes <b>wilaya</b>, <b>domicile</b>, <b>bureau</b> (montants en DA). Vous verrez les changements avant de valider. Cellule vide = wilaya non livrée avec ce mode (le client ne peut pas commander).{" "}
          <a href={`/admin/livraison/${carrier.code}/tarifs.csv`}>Télécharger les tarifs actuels (modèle)</a>
        </p>
        <RateImport code={carrier.code} />
      </section>

      <section className="a-card">
        <h2>Tarifs par wilaya</h2>
        <p className="a-muted">
          {filled} wilayas sur {WILAYAS.length} ont un tarif · dernière mise à jour : {dateFr(carrier.ratesUpdatedAt)}
        </p>
        <form action={saveRatesTableAction}>
          <input type="hidden" name="code" value={carrier.code} />
          <div className="a-table-wrap a-rates">
            <table className="a-table">
              <thead>
                <tr>
                  <th>Wilaya</th>
                  <th>Domicile (DA)</th>
                  <th>Bureau (DA)</th>
                </tr>
              </thead>
              <tbody>
                {WILAYAS.map((w) => {
                  const r = rates.get(w.code);
                  return (
                    <tr key={w.code}>
                      <td>
                        {w.code} - {w.fr}
                      </td>
                      <td>
                        <input name={`home_${w.code}`} className="a-input a-input-num" inputMode="numeric" defaultValue={r?.home ?? ""} aria-label={`Domicile, ${w.fr}`} />
                      </td>
                      <td>
                        <input name={`desk_${w.code}`} className="a-input a-input-num" inputMode="numeric" defaultValue={r?.desk ?? ""} aria-label={`Bureau, ${w.fr}`} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <button type="submit" className="a-btn a-sticky-btn">
            Enregistrer le tableau
          </button>
        </form>
      </section>
    </AdminShell>
  );
}
