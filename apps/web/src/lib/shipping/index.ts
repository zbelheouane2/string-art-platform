import type { CarrierApiAccount } from "@/lib/settingsSchemas";
import type { FetchLike, ShippingProvider } from "./types";
import { yalidineProvider } from "./yalidine";
import { zrExpressProvider } from "./zrexpress";

/**
 * Transporteurs avec API (code de la société → adaptateur). Les identifiants
 * sont saisis dans l'admin (Livraison > société > Compte API) ; tant qu'ils
 * manquent, les colis se créent à la main chez le transporteur.
 */
export const CARRIER_ADAPTERS: Record<string, { label: string; idLabel: string; tokenLabel: string; make: (c: { apiId: string; apiToken: string }, f?: FetchLike) => ShippingProvider }> = {
  yalidine: { label: "Yalidine", idLabel: "API ID", tokenLabel: "API Token", make: yalidineProvider },
  zrexpress: { label: "ZR Express", idLabel: "Identifiant du compte (Tenant)", tokenLabel: "Clé API", make: zrExpressProvider },
};

/** Adaptateur prêt à l'emploi pour une société, ou null (pas d'API, désactivé ou identifiants manquants). */
export function providerFor(code: string, account: CarrierApiAccount | undefined, fetchImpl?: FetchLike): ShippingProvider | null {
  const a = CARRIER_ADAPTERS[code];
  if (!a || !account?.enabled) return null;
  const p = a.make({ apiId: account.apiId, apiToken: account.apiToken }, fetchImpl);
  return p.isConfigured() ? p : null;
}

export type { CarrierStatus, Parcel, ShippingProvider } from "./types";
export { CarrierError } from "./types";
