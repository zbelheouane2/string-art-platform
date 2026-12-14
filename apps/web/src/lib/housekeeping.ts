import "server-only";
import { commerce } from "@/config/commerce";
import { sendDueAlerts } from "./admin/alertsData";
import { syncParcelStatuses } from "./admin/parcels";
import { db } from "./db";
import { purgeAntiAbuseRows, purgeLeads, purgePortraits } from "./retention";

const EVERY_MS = 6 * 3_600_000;
let last = 0;
let lastAlerts = 0;
let lastParcels = 0;

/**
 * Ménage périodique sans tâche planifiée (l'offre gratuite de Render n'en a pas) :
 * déclenché par la visite régulière de /api/health, au plus une fois toutes les
 * 6 heures, sans retarder la réponse.
 */
export function maybeHousekeep(now = Date.now()) {
  // Alertes de l'admin (stock bas, chute des ventes…) : toutes les 30 minutes.
  if (now - lastAlerts >= commerce.alerts.checkEveryMinutes * 60_000) {
    lastAlerts = now;
    sendDueAlerts().catch((e) => console.error("[alertes] vérification impossible", e instanceof Error ? e.message : e));
  }
  // État des colis (livré, retourné…) chez les transporteurs avec compte API.
  if (now - lastParcels >= commerce.parcelSyncEveryMinutes * 60_000) {
    lastParcels = now;
    syncParcelStatuses().catch((e) => console.error("[livraison] synchronisation des colis impossible", e instanceof Error ? e.message : e));
  }
  if (now - last < EVERY_MS) return;
  last = now;
  purgePortraits(db()).catch((e) => console.error("[ménage] effacement des portraits impossible", e instanceof Error ? e.message : e));
  purgeLeads(db()).catch((e) => console.error("[ménage] effacement des commandes non terminées impossible", e instanceof Error ? e.message : e));
  purgeAntiAbuseRows(db()).catch((e) => console.error("[ménage] effacement des compteurs anti-abus impossible", e instanceof Error ? e.message : e));
}
