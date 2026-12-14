/**
 * Réglages du parcours client (codes, générations, commandes). Les prix, devises,
 * moyens de paiement et de livraison sont en base (tables Price, PaymentMethod,
 * DeliveryMethod) : rien de tout cela n'est écrit ici.
 */
export const commerce = {
  /** Marché utilisé tant que le visiteur ne peut pas en choisir un autre. */
  defaultMarket: process.env.DEFAULT_MARKET ?? "DZ",
  /** Produit vendu par le bouton « Commander ». */
  kitSlug: "kit-portrait-50",
  maxQuantity: 5,
  /**
   * Frais comptés quand aucun tarif n'est saisi dans l'admin pour la wilaya
   * et le mode choisis (choix du propriétaire : 0 en attendant les vrais tarifs).
   */
  missingRateFeeMinor: 0,
  /** Durée pendant laquelle un appareil garde le code ouvert. */
  codeSessionDays: 30,
  /** Anti force brute : essais de codes inconnus autorisés par appareil et par fenêtre. */
  codeAttempts: { max: 8, windowMinutes: 15 },
  /**
   * Anti-spam des commandes : commandes acceptées par appareil (empreinte de l'IP)
   * et par fenêtre. Réglable par ORDER_LIMIT_PER_HOUR (les tests en passent beaucoup).
   */
  orderLimit: { max: Number(process.env.ORDER_LIMIT_PER_HOUR) || 5, windowMinutes: 60 },
  /** Cadrages automatiques (gratuits) acceptés par code et par fenêtre : protège le moteur. */
  frameLimit: { max: 30, windowMinutes: 15 },
  /** Durée de validité du lien de la page de confirmation d'une commande. */
  confirmationLinkHours: 72,
  /** Nombre de portraits qu'un code peut calculer avant d'en valider un. */
  maxGenerationsPerCode: 10,
  /** Conservation de la photo : elle n'est pas stockée (0 jour), seule son empreinte reste. */
  photoRetentionDays: 0,
  /**
   * Jours pendant lesquels un portrait terminé (dernier fil atteint) reste
   * consultable, avant l'effacement de ses instructions pour libérer la base.
   */
  finishedPortraitRetentionDays: 7,
  /**
   * Commandes non terminées (téléphone saisi, formulaire pas envoyé) :
   * - affichées dans l'admin après `quietMinutes` (le client est peut-être encore en train de remplir) ;
   * - effacées après `retentionDays` jours ;
   * - au plus `maxPerDevicePerHour` nouvelles fiches par appareil (anti-spam).
   */
  leads: { quietMinutes: 20, retentionDays: 30, maxPerDevicePerHour: 10 },
  /** Mise à jour automatique de l'état des colis chez les transporteurs ayant un compte API. */
  parcelSyncEveryMinutes: 60,
  /**
   * Alertes automatiques de l'admin (tableau de bord, téléphones, Telegram) :
   * stock bas à `lowStock` articles ; code promo presque épuisé à `promoUsedPercent` % ;
   * commandes à confirmer depuis plus de `pendingHours` heures ; une même alerte
   * n'est renvoyée qu'après `repeatHours` heures.
   */
  alerts: { lowStock: 5, promoUsedPercent: 80, pendingHours: 24, repeatHours: 24, checkEveryMinutes: 30 },
  /** Taille maximale d'une photo envoyée. */
  maxPhotoBytes: 15 * 1024 * 1024,
  acceptedPhotoTypes: ["image/jpeg", "image/png", "image/webp"],
} as const;
