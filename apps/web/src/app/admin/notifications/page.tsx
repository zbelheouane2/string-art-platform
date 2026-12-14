import { requireAdmin } from "@/lib/admin/auth";
import { can } from "@/lib/admin/permissions";
import { db } from "@/lib/db";
import { pushKeys } from "@/lib/notify/adminAlerts";
import { getSetting } from "@/lib/settings";
import { removeDeviceAction, saveTelegramAction, testPushAction, testTelegramAction } from "../_actions/notifications";
import { AdminShell, Flash, dateFr } from "../AdminShell";
import { PushToggle } from "../_ui/PushToggle";

export const dynamic = "force-dynamic";

/** Notifications : application installée sur le téléphone (Web Push) et Telegram. */
export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const me = await requireAdmin("orders");
  const q = await searchParams;
  const admin = can(me.role, "settings");
  const [keys, cfg, devices] = await Promise.all([
    pushKeys(),
    getSetting("notifications"),
    db().pushSubscription.findMany({ where: admin ? {} : { adminUid: me.uid }, orderBy: { createdAt: "desc" } }),
  ]);
  return (
    <AdminShell title="Notifications" current="/admin/notifications" lead="Soyez prévenu à chaque nouvelle commande, sans ouvrir l'admin. Les messages ne contiennent ni le nom ni le téléphone du client.">
      <Flash ok={q.ok} error={q.erreur} />

      <section className="a-card a-stack" aria-labelledby="push-title">
        <h2 id="push-title">Sur ce téléphone ou cet ordinateur</h2>
        <ol className="a-steps">
          <li>
            <strong>Installez l&apos;admin</strong> sur l&apos;écran d&apos;accueil. Android (Chrome) : menu ⋮ → <em>Installer l&apos;application</em> ou <em>Ajouter à l&apos;écran d&apos;accueil</em>. iPhone (Safari) : <em>Partager</em> → <em>Sur l&apos;écran d&apos;accueil</em>.
          </li>
          <li>
            <strong>Ouvrez « Deekra admin »</strong> depuis l&apos;écran d&apos;accueil, revenez ici et touchez le bouton ci-dessous.
          </li>
        </ol>
        <PushToggle publicKey={keys.publicKey} />
        {devices.length > 0 && (
          <>
            <h3>Appareils qui reçoivent les notifications</h3>
            <ul className="a-list">
              {devices.map((d) => (
                <li key={d.id} className="a-inline">
                  <span>
                    {d.label ?? "Appareil"} <span className="a-muted">· ajouté le {dateFr(d.createdAt)}{admin && ` · ${d.adminUid === "owner" ? "propriétaire" : "compte employé ou nominatif"}`}</span>
                  </span>
                  <form action={removeDeviceAction}>
                    <input type="hidden" name="id" value={d.id} />
                    <button type="submit" className="a-btn a-btn-sm a-btn-ghost">
                      Retirer
                    </button>
                  </form>
                </li>
              ))}
            </ul>
            <form action={testPushAction}>
              <button type="submit" className="a-btn a-btn-ghost">
                Envoyer une notification d&apos;essai
              </button>
            </form>
          </>
        )}
      </section>

      {admin && (
        <form action={saveTelegramAction} className="a-card a-stack" aria-labelledby="tg-title">
          <h2 id="tg-title">Telegram (facultatif)</h2>
          <p className="a-muted">Pratique si plusieurs personnes doivent être prévenues : créez un groupe Telegram et ajoutez-y votre bot.</p>
          <ol className="a-steps">
            <li>
              Dans Telegram, écrivez à <strong>@BotFather</strong>, envoyez <code>/newbot</code> et suivez les questions. Il vous donne un <strong>jeton</strong> (123456789:AAH…).
            </li>
            <li>
              Écrivez <code>/start</code> à votre nouveau bot (ou ajoutez-le à votre groupe).
            </li>
            <li>
              Écrivez à <strong>@userinfobot</strong> pour connaître votre <strong>identifiant</strong> (des chiffres ; pour un groupe, il commence par -).
            </li>
          </ol>
          <label className="a-field">
            <span>Jeton du bot {cfg.telegramToken && <span className="a-muted">(enregistré : …{cfg.telegramToken.slice(-4)}. Laissez vide pour le garder)</span>}</span>
            <input name="telegramToken" className="a-input" autoComplete="off" dir="ltr" placeholder="123456789:AAH…" />
          </label>
          <label className="a-field">
            <span>Identifiant de la discussion</span>
            <input name="telegramChatId" className="a-input" dir="ltr" inputMode="numeric" defaultValue={cfg.telegramChatId} placeholder="123456789" />
          </label>
          <label className="a-check">
            <input type="checkbox" name="telegramEnabled" defaultChecked={cfg.telegramEnabled} />
            <span>
              <strong>Envoyer les notifications sur Telegram</strong>
            </span>
          </label>
          <fieldset className="a-stack">
            <legend>Quoi notifier (téléphones et Telegram)</legend>
            <label className="a-check">
              <input type="checkbox" name="evNewOrder" defaultChecked={cfg.events.newOrder} />
              <span>Chaque nouvelle commande (montant, wilaya, articles, niveau de risque)</span>
            </label>
            <label className="a-check">
              <input type="checkbox" name="evAlerts" defaultChecked={cfg.events.alerts} />
              <span>Les alertes automatiques (stock bas, Google Sheet en échec…)</span>
            </label>
          </fieldset>
          {cfg.lastTelegramTestOk !== null && <p className={cfg.lastTelegramTestOk ? "a-muted" : "a-flash a-flash-error"}>Dernier essai Telegram : {cfg.lastTelegramTestOk ? "réussi" : "échoué"}.</p>}
          <div className="a-actions">
            <button type="submit" className="a-btn">
              Enregistrer
            </button>
            <button type="submit" formAction={testTelegramAction} className="a-btn a-btn-ghost" disabled={!cfg.telegramToken || !cfg.telegramChatId}>
              Envoyer un message d&apos;essai
            </button>
          </div>
        </form>
      )}
    </AdminShell>
  );
}
