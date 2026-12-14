import { WILAYAS } from "@/config/wilayas";
import { carrierRequest, dinars, localPhone } from "./http";
import { CarrierError, type CarrierStatus, type FetchLike, type Parcel, type ShippingProvider } from "./types";

/**
 * ZR Express, nouvelle plateforme (api.zrexpress.app). Authentification par
 * en-têtes X-Tenant (identifiant du compte) et X-Api-Key.
 * ⚠️ Les chemins et noms de champs ci-dessous suivent la documentation publique
 * disponible fin 2026 mais n'ont pas pu être vérifiés sans compte : ils sont
 * regroupés ici pour être corrigés en un seul endroit à l'ouverture du compte
 * (voir docs/espace-admin.md, « Comptes des sociétés de livraison »).
 */
export const ZR_BASE = "https://api.zrexpress.app/api/v1";
export const ZR_PATHS = { test: "/wilayas", create: "/parcels/bulk", status: (t: string) => `/parcels/${encodeURIComponent(t)}` };
/** Montant maximal à encaisser accepté par ZR Express (en DA). */
export const ZR_MAX_COD_DA = 150_000;

export function zrParcelBody(p: Parcel) {
  const w = WILAYAS.find((x) => x.code === p.destination.wilayaCode);
  return {
    externalId: p.orderNumber,
    customerName: p.recipient.fullName,
    customerPhone: localPhone(p.recipient.phone),
    wilayaCode: Number(p.destination.wilayaCode),
    wilaya: w?.fr ?? "",
    commune: p.destination.commune,
    address: p.destination.address || p.destination.commune,
    productDescription: p.productList,
    amount: dinars(p.codAmountMinor),
    deliveryType: p.destination.toDesk ? "stopdesk" : "home",
    quantity: p.quantity,
  };
}

export function mapZrStatus(label: string): CarrierStatus {
  const s = label.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  if (!s.trim()) return "unknown";
  if (/(^|\b)(livre|delivered)\b/.test(s) && !s.includes("non livre")) return "delivered";
  if (/retour|returned/.test(s)) return "returned";
  if (/preparation|created|en attente|pending/.test(s)) return "preparing";
  return "in_transit";
}

export function zrExpressProvider(creds: { apiId: string; apiToken: string }, fetchImpl: FetchLike = fetch as unknown as FetchLike): ShippingProvider {
  const headers = { "X-Tenant": creds.apiId, "X-Api-Key": creds.apiToken };
  const call = (path: string, method: string, body?: unknown) => carrierRequest(fetchImpl, "ZR Express", ZR_BASE + path, method, headers, body);
  return {
    id: "zrexpress",
    isConfigured: () => !!creds.apiId && !!creds.apiToken,
    async testConnection() {
      await call(ZR_PATHS.test, "GET");
    },
    async createParcel(p) {
      if (p.destination.toDesk) throw new CarrierError("Retrait au bureau : créez ce colis à la main chez ZR Express (choix du bureau), puis saisissez son numéro.");
      if (dinars(p.codAmountMinor) > ZR_MAX_COD_DA) throw new CarrierError(`ZR Express n'encaisse pas plus de ${ZR_MAX_COD_DA.toLocaleString("fr")} DA par colis.`);
      const res = (await call(ZR_PATHS.create, "POST", { parcels: [zrParcelBody(p)] })) as Record<string, unknown>;
      const list = (Array.isArray(res) ? res : Array.isArray(res?.parcels) ? res.parcels : Array.isArray(res?.data) ? res.data : [res]) as Record<string, unknown>[];
      const first = list[0] ?? {};
      const tracking = [first.trackingNumber, first.tracking, first.tracking_number].find((v) => typeof v === "string" && v) as string | undefined;
      if (!tracking) throw new CarrierError("ZR Express n'a pas renvoyé de numéro de colis : vérifiez le colis sur leur site.");
      return { trackingNumber: tracking, labelUrl: null };
    },
    async parcelStatus(tracking) {
      const res = (await call(ZR_PATHS.status(tracking), "GET")) as Record<string, unknown>;
      const data = (res?.data ?? res) as Record<string, unknown>;
      const label = String(data?.status ?? data?.lastStatus ?? data?.state ?? "");
      return { status: mapZrStatus(label), label };
    },
  };
}
