/**
 * Contrat commun aux sociétés de livraison (Yalidine, ZR Express, …).
 * Chaque mode de livraison en base (DeliveryMethod.provider) pointe vers un
 * adaptateur. Ajouter un transporteur = écrire un adaptateur et l'enregistrer
 * dans `index.ts`, puis ajouter ses modes de livraison en base : le formulaire
 * de commande ne change pas.
 */
export interface Parcel {
  orderNumber: string;
  recipient: { fullName: string; phone: string };
  destination: { wilayaCode: string; commune: string; address: string; toDesk: boolean };
  /** Montant à encaisser à la livraison (0 si déjà payé), en unité mineure. */
  codAmountMinor: number;
  currency: string;
  quantity: number;
  /** Description courte du contenu (« 1 × Kit portrait »), sans donnée personnelle. */
  productList: string;
  /** Wilaya de départ (code « 16 »). */
  fromWilayaCode: string;
}

/** État d'un colis chez le transporteur, ramené à ce qui change l'état de la commande. */
export type CarrierStatus = "preparing" | "in_transit" | "delivered" | "returned" | "unknown";

export interface ShippingProvider {
  /** Identifiant enregistré dans DeliveryMethod.provider. */
  id: string;
  /** Faux tant que les clés du compte marchand ne sont pas configurées. */
  isConfigured(): boolean;
  /** Crée le colis chez le transporteur et renvoie le numéro de suivi. */
  createParcel(parcel: Parcel): Promise<{ trackingNumber: string; labelUrl?: string | null }>;
  /** Frais de livraison réels, quand le transporteur les fournit. */
  quote?(destination: Parcel["destination"]): Promise<{ amountMinor: number; currency: string } | null>;
  /** Dernier état connu du colis et son libellé chez le transporteur. */
  parcelStatus?(trackingNumber: string): Promise<{ status: CarrierStatus; label: string }>;
  /** Vérifie que les identifiants sont acceptés (bouton « Tester » de l'admin). */
  testConnection?(): Promise<void>;
}

/** Erreur lisible renvoyée par un transporteur (message affichable dans l'admin, sans donnée client). */
export class CarrierError extends Error {
  constructor(message: string, readonly httpStatus?: number) {
    super(message);
    this.name = "CarrierError";
  }
}

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown>; text(): Promise<string> }>;
