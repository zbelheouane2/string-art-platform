import QRCode from "qrcode";
import { OWNER_UID, requireAdmin } from "@/lib/admin/auth";
import { go } from "@/lib/admin/actionHelpers";
import { readOwnerTotp } from "@/lib/admin/ownerTotp";
import { otpauthUrl } from "@/lib/admin/totp";
import { cancelTotpAction, disableTotpAction, startTotpAction } from "../_actions/security";
import { AdminShell, Flash, dateFr } from "../AdminShell";
import { ConfirmTotpForm, RecoveryCodesForm } from "../_ui/TotpForms";

export const dynamic = "force-dynamic";

/** Double vérification du propriétaire : mot de passe + code à 6 chiffres d'une application sur le téléphone. */
export default async function SecurityPage({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const me = await requireAdmin("users");
  if (me.uid !== OWNER_UID) go("/admin", { erreur: "Réservé au propriétaire (connexion « admin »)." });
  const q = await searchParams;
  const t = await readOwnerTotp();
  const pending = !t.enabled && !!t.secret;
  const qr = pending ? await QRCode.toString(otpauthUrl(t.secret, "admin", "Deekra admin"), { type: "svg", margin: 1, width: 200 }) : null;
  return (
    <AdminShell title="Double vérification" current="/admin/securite" lead="Protège la connexion du propriétaire : en plus du mot de passe, un code à 6 chiffres affiché par une application sur votre téléphone. Même si quelqu'un vole le mot de passe, il ne peut pas entrer.">
      <Flash ok={q.ok} error={q.erreur} />
      {t.enabled ? (
        <>
          <section className="a-card a-stack a-sheet-status a-sheet-ok">
            <div>
              <h2>Active</h2>
              <p>
                Depuis le {t.enabledAt ? dateFr(new Date(t.enabledAt)) : "—"}. Codes de secours restants : <strong>{t.recovery.length}</strong>.
              </p>
            </div>
          </section>
          <section className="a-card a-stack">
            <h2>Nouveaux codes de secours</h2>
            <p className="a-muted">Les anciens codes ne marcheront plus.</p>
            <RecoveryCodesForm />
          </section>
          <form action={disableTotpAction} className="a-card a-stack">
            <h2>Désactiver</h2>
            <label className="a-field">
              <span>Code à 6 chiffres de l&apos;application</span>
              <input name="code" className="a-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required />
            </label>
            <div>
              <button type="submit" className="a-btn a-btn-ghost">
                Désactiver la double vérification
              </button>
            </div>
          </form>
        </>
      ) : pending ? (
        <section className="a-card a-stack">
          <h2>Activer en 2 minutes</h2>
          <ol className="a-steps">
            <li>
              Installez une application d&apos;authentification sur votre téléphone : <strong>Google Authenticator</strong>, <strong>Microsoft Authenticator</strong> ou <strong>2FAS</strong>.
            </li>
            <li>
              Dans l&apos;application, touchez <em>+</em> puis <em>Scanner un code QR</em> et scannez ce code :
              {/* QR généré sur le serveur (SVG sans script). */}
              <div className="a-qr" dangerouslySetInnerHTML={{ __html: qr! }} />
              <p className="a-muted a-small">
                Impossible de scanner ? Saisissez cette clé : <code dir="ltr">{t.secret.replace(/(.{4})/g, "$1 ").trim()}</code>
              </p>
            </li>
            <li>Tapez le code à 6 chiffres affiché par l&apos;application :</li>
          </ol>
          <ConfirmTotpForm />
          <form action={cancelTotpAction}>
            <button type="submit" className="a-link-btn">
              Annuler
            </button>
          </form>
        </section>
      ) : (
        <form action={startTotpAction} className="a-card a-stack">
          <h2>Pas encore activée</h2>
          <p>Recommandé : l&apos;admin donne accès aux commandes, aux clients et aux prix.</p>
          <div>
            <button type="submit" className="a-btn">
              Activer la double vérification
            </button>
          </div>
        </form>
      )}
    </AdminShell>
  );
}
