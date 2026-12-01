"use server";

import { OWNER_UID, requireAdmin } from "@/lib/admin/auth";
import { audit, go, refreshSite, str } from "@/lib/admin/actionHelpers";
import { ERASE_CONFIRM_WORD, eraseCustomerData } from "@/lib/admin/erasure";
import { db } from "@/lib/db";

/**
 * Demande d'effacement d'un client (loi 18-07) : réservée au propriétaire,
 * confirmée en tapant EFFACER, notée dans le journal (numéros de commande seulement).
 */
export async function eraseCustomerAction(form: FormData): Promise<void> {
  const me = await requireAdmin("customers");
  const back = str(form, "back", 20) === "clients" ? "/admin/clients" : "/admin/commandes";
  if (me.uid !== OWNER_UID) go(back, { erreur: "L'effacement des données d'un client est réservé au propriétaire." });
  const number = str(form, "number", 20).toUpperCase();
  if (!/^DK-[0-9A-Z]{6}$/.test(number)) go(back, { erreur: "Commande invalide." });
  if (str(form, "confirm", 20).toUpperCase() !== ERASE_CONFIRM_WORD) go(back, { erreur: `Rien n'a été effacé : tapez ${ERASE_CONFIRM_WORD} pour confirmer.` });
  const r = await eraseCustomerData(db(), number);
  if (!r.ok) {
    if (r.reason === "notFound") go(back, { erreur: "Commande introuvable." });
    if (r.reason === "alreadyErased") go(back, { erreur: `Les données de la commande ${number} sont déjà effacées.` });
    if (r.reason === "inProgress") go(back, { erreur: `Rien n'a été effacé : la commande ${r.orders.join(", ")} n'est pas terminée. Annulez-la ou attendez qu'elle soit livrée, puis recommencez.` });
  }
  const done = r as Extract<typeof r, { ok: true }>;
  await audit(me.actor, "customer.erased", done.orders[0], { orders: done.orders, leads: done.leads, reviews: done.reviews });
  if (done.reviews > 0) refreshSite();
  go(back, {
    ok: `Données effacées pour ${done.orders.length === 1 ? "la commande" : "les commandes"} ${done.orders.join(", ")}. Pensez à effacer aussi ${done.orders.length === 1 ? "cette ligne" : "ces lignes"} dans la Google Sheet, et dans les fichiers Excel déjà téléchargés.`,
  });
}
