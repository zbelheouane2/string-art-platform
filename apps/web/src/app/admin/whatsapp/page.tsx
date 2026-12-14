import { requireAdmin } from "@/lib/admin/auth";
import { brand } from "@/config/brand";
import { site } from "@/config/site";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { clearWhatsappAction, newVerifyTokenAction, saveWhatsappAction, testWhatsappAction } from "../_actions/whatsapp";
import { AdminShell, Flash } from "../AdminShell";

export const dynamic = "force-dynamic";

/** WhatsApp Business (API Cloud de Meta) : compte, modèles de message, envoi automatique et réponses. */
export default async function WhatsappPage({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  await requireAdmin("settings");
  const q = await searchParams;
  const s = await getSetting("whatsapp");
  const since = new Date(Date.now() - 30 * 86_400_000);
  const [sent, replies] = await Promise.all([
    db().whatsAppMessage.groupBy({ by: ["status"], where: { createdAt: { gte: since } }, _count: true }),
    db().whatsAppMessage.count({ where: { createdAt: { gte: since }, reply: { not: null } } }),
  ]);
  const total = sent.reduce((n, r) => n + r._count, 0);
  const webhook = `${site.url}/api/whatsapp/webhook`;
  return (
    <AdminShell title="WhatsApp Business" current="/admin/whatsapp" lead="Envoi automatique des demandes de confirmation et des numéros de colis, et confirmation de la commande quand le client répond « Oui ». En attendant le compte, les boutons WhatsApp manuels des commandes restent disponibles.">
      <Flash ok={q.ok} error={q.erreur} />

      <section className="a-card a-stack">
        <h2>État</h2>
        <p>
          {!s.accessToken ? <span className="a-pill">Pas encore de compte</span> : s.enabled ? <span className="a-pill a-pill-on">Actif</span> : <span className="a-pill">Enregistré, pas activé</span>}
          {s.lastTestOk !== null && <> · dernier test : {s.lastTestOk ? "réussi" : "échoué"}</>}
        </p>
        {total > 0 && (
          <p className="a-muted">
            30 derniers jours : {total} message(s) envoyé(s){sent.map((r) => ` · ${r._count} ${({ sent: "envoyé(s)", delivered: "reçu(s)", read: "lu(s)", failed: "en échec" } as Record<string, string>)[r.status] ?? r.status}`).join("")} · {replies} réponse(s).
          </p>
        )}
      </section>

      <section className="a-card a-stack">
        <h2>Compte Meta</h2>
        <ol className="a-steps">
          <li>
            Dans <em>Meta for Developers</em>, créez une application de type <em>Business</em> et ajoutez le produit <em>WhatsApp</em> ; reliez votre numéro professionnel.
          </li>
          <li>
            Copiez l&apos;<strong>identifiant du numéro de téléphone</strong> (Phone number ID) et un <strong>jeton d&apos;accès permanent</strong> (utilisateur système du Business Manager, droit <code>whatsapp_business_messaging</code>).
          </li>
          <li>
            Copiez le <strong>secret de l&apos;application</strong> (Paramètres de l&apos;app &gt; Général) : il sert à vérifier que les réponses viennent bien de Meta.
          </li>
        </ol>
        <form action={saveWhatsappAction} className="a-grid">
          <label>
            Identifiant du numéro (Phone number ID)
            <input name="phoneNumberId" className="a-input" dir="ltr" inputMode="numeric" defaultValue={s.phoneNumberId} maxLength={30} />
          </label>
          <label>
            Jeton d&apos;accès
            <input name="accessToken" type="password" className="a-input" dir="ltr" autoComplete="new-password" maxLength={600} placeholder={s.accessToken ? "enregistré : laisser vide pour garder" : ""} />
          </label>
          <label>
            Secret de l&apos;application
            <input name="appSecret" type="password" className="a-input" dir="ltr" autoComplete="new-password" maxLength={100} placeholder={s.appSecret ? "enregistré : laisser vide pour garder" : ""} />
          </label>
          <label>
            Modèle « confirmation » (nom chez Meta)
            <input name="tplConfirmation" className="a-input" dir="ltr" defaultValue={s.templates.confirmation} placeholder="confirmation_commande" maxLength={512} />
          </label>
          <label>
            Modèle « suivi du colis » (nom chez Meta)
            <input name="tplTracking" className="a-input" dir="ltr" defaultValue={s.templates.tracking} placeholder="suivi_colis" maxLength={512} />
          </label>
          <fieldset className="a-span a-grid">
            <legend>Langue des modèles chez Meta, selon la langue du client</legend>
            <label>
              Français
              <input name="langFr" className="a-input a-input-sm" dir="ltr" defaultValue={s.languages.fr} maxLength={10} />
            </label>
            <label>
              Anglais
              <input name="langEn" className="a-input a-input-sm" dir="ltr" defaultValue={s.languages.en} maxLength={10} />
            </label>
            <label>
              Arabe
              <input name="langAr" className="a-input a-input-sm" dir="ltr" defaultValue={s.languages.ar} maxLength={10} />
            </label>
          </fieldset>
          <fieldset className="a-span a-checks">
            <legend>Utilisation</legend>
            <label>
              <input type="checkbox" name="enabled" defaultChecked={s.enabled} /> WhatsApp Business actif
            </label>
            <label>
              <input type="checkbox" name="autoConfirmation" defaultChecked={s.autoConfirmation} /> Envoyer la demande de confirmation dès qu&apos;une commande arrive
            </label>
            <label>
              <input type="checkbox" name="autoTracking" defaultChecked={s.autoTracking} /> Envoyer le numéro de colis quand la commande passe à « Expédiée »
            </label>
          </fieldset>
          <button type="submit" className="a-btn">
            Enregistrer
          </button>
        </form>
        {s.accessToken && (
          <div className="a-inline">
            <form action={testWhatsappAction}>
              <button type="submit" className="a-btn a-btn-ghost">
                Tester la connexion
              </button>
            </form>
            <form action={clearWhatsappAction}>
              <button type="submit" className="a-btn a-btn-ghost a-btn-danger">
                Effacer le jeton et le secret
              </button>
            </form>
          </div>
        )}
      </section>

      <section className="a-card a-stack">
        <h2>Réponses des clients (webhook)</h2>
        <p className="a-muted">Dans l&apos;application Meta, WhatsApp &gt; Configuration &gt; Webhook : collez ces deux valeurs, puis abonnez-vous au champ <code>messages</code>.</p>
        <dl className="a-dl">
          <dt>Adresse de rappel (Callback URL)</dt>
          <dd>
            <code dir="ltr">{webhook}</code>
          </dd>
          <dt>Jeton de vérification (Verify token)</dt>
          <dd>{s.verifyToken ? <code dir="ltr">{s.verifyToken}</code> : <span className="a-muted">créé au premier enregistrement</span>}</dd>
        </dl>
        <form action={newVerifyTokenAction}>
          <button type="submit" className="a-btn a-btn-sm a-btn-ghost">
            {s.verifyToken ? "Créer un nouveau jeton de vérification" : "Créer le jeton de vérification"}
          </button>
        </form>
      </section>

      <section className="a-card a-stack">
        <h2>Modèles à créer chez Meta</h2>
        <p className="a-muted">Meta n&apos;autorise que des modèles approuvés pour écrire en premier au client. Créez-les dans le Gestionnaire WhatsApp, catégorie « Utilitaire », dans chaque langue utilisée, avec ces variables dans cet ordre :</p>
        <ul className="a-list">
          <li>
            <strong>Confirmation</strong> : {"{{1}}"} prénom, {"{{2}}"} numéro de commande, {"{{3}}"} total ; deux boutons de réponse rapide : « Oui, je confirme » puis « Annuler ».
            <br />
            <span className="a-muted">Exemple : « Bonjour {"{{1}}"}, merci pour votre commande {"{{2}}"} chez {brand.name} ({"{{3}}"}). Confirmez-vous la commande ? »</span>
          </li>
          <li>
            <strong>Suivi du colis</strong> : {"{{1}}"} prénom, {"{{2}}"} numéro de commande, {"{{3}}"} société de livraison, {"{{4}}"} numéro de colis.
          </li>
        </ul>
        <p className="a-muted">« Oui » confirme la commande toute seule (le stock est retiré comme d&apos;habitude). « Annuler » ou une autre réponse devient une note sur la fiche de la commande : l&apos;annulation reste décidée par l&apos;équipe.</p>
      </section>
    </AdminShell>
  );
}
