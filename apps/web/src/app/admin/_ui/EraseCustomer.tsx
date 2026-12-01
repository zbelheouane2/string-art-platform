import { eraseCustomerAction } from "../_actions/customers";
import { ERASE_CONFIRM_WORD } from "@/lib/admin/erasure";

/**
 * Bouton « Effacer les données » (propriétaire seulement), replié par défaut :
 * il faut l'ouvrir, lire ce qui va se passer et taper EFFACER.
 */
export function EraseCustomer({ number, back }: { number: string; back: "clients" | "commandes" }) {
  const id = `erase-${back}-${number}`;
  return (
    <details className="a-erase">
      <summary>Effacer les données…</summary>
      <form action={eraseCustomerAction} className="a-erase-form">
        <input type="hidden" name="number" value={number} />
        <input type="hidden" name="back" value={back} />
        <p className="a-small">
          À faire quand le client demande la suppression de ses informations. Son nom, ses téléphones, son e-mail, sa commune, sa note et son message cadeau seront effacés de
          toutes ses commandes, ainsi que ses relances et ses avis. Les montants et la wilaya restent pour les statistiques. <strong>Impossible à annuler.</strong>
        </p>
        <label htmlFor={id} className="a-small">
          Tapez {ERASE_CONFIRM_WORD} pour confirmer
        </label>
        <div className="a-inline">
          <input id={id} name="confirm" className="a-input a-input-sm" required pattern={ERASE_CONFIRM_WORD} autoComplete="off" dir="ltr" maxLength={20} />
          <button type="submit" className="a-btn a-btn-sm a-btn-danger">
            Effacer
          </button>
        </div>
      </form>
    </details>
  );
}
