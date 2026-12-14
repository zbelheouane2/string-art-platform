import { WILAYAS } from "@/config/wilayas";
import { carrierRequest, dinars, localPhone, splitName } from "./http";
import { CarrierError, type CarrierStatus, type FetchLike, type Parcel, type ShippingProvider } from "./types";

export const YALIDINE_BASE = "https://api.yalidine.app/v1";

const wilayaName = (code: string) => WILAYAS.find((w) => w.code === code)?.fr ?? "";

/** Corps d'un colis pour POST /parcels/ (documentation Yalidine, API v1). */
export function yalidineParcelBody(p: Parcel) {
  const { first, last } = splitName(p.recipient.fullName);
  return {
    order_id: p.orderNumber,
    from_wilaya_name: wilayaName(p.fromWilayaCode),
    firstname: first,
    familyname: last,
    contact_phone: localPhone(p.recipient.phone),
    address: p.destination.address || p.destination.commune,
    to_commune_name: p.destination.commune,
    to_wilaya_name: wilayaName(p.destination.wilayaCode),
    product_list: p.productList,
    price: dinars(p.codAmountMinor),
    do_insurance: false,
    declared_value: dinars(p.codAmountMinor),
    length: 0,
    width: 0,
    height: 0,
    weight: 0,
    freeshipping: false,
    is_stopdesk: false,
    has_exchange: false,
  };
}

/** Ramène le libellé Yalidine (« Livré », « Retourné au vendeur »…) à un état de commande. */
export function mapYalidineStatus(label: string): CarrierStatus {
  const s = label.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  if (!s) return "unknown";
  if (s === "livre" || s.startsWith("livre ")) return "delivered";
  if (s.startsWith("retour") || s.startsWith("retourne")) return "returned";
  if (s.includes("preparation") || s === "pret a expedier") return "preparing";
  return "in_transit";
}

export function yalidineProvider(creds: { apiId: string; apiToken: string }, fetchImpl: FetchLike = fetch as unknown as FetchLike): ShippingProvider {
  const headers = { "X-API-ID": creds.apiId, "X-API-TOKEN": creds.apiToken };
  const call = (path: string, method: string, body?: unknown) => carrierRequest(fetchImpl, "Yalidine", YALIDINE_BASE + path, method, headers, body);
  return {
    id: "yalidine",
    isConfigured: () => !!creds.apiId && !!creds.apiToken,
    async testConnection() {
      await call("/wilayas/?page_size=1", "GET");
    },
    async createParcel(p) {
      if (p.destination.toDesk) throw new CarrierError("Retrait au bureau : créez ce colis à la main chez Yalidine (choix du bureau), puis saisissez son numéro.");
      const body = yalidineParcelBody(p);
      if (!body.from_wilaya_name) throw new CarrierError("Choisissez la wilaya de départ des colis dans Livraison > Yalidine.");
      if (!body.to_wilaya_name || !body.to_commune_name) throw new CarrierError("Adresse incomplète : wilaya ou commune manquante.");
      const res = (await call("/parcels/", "POST", [body])) as Record<string, { success?: boolean; tracking?: string; label?: string; message?: string }>;
      const r = res?.[p.orderNumber] ?? Object.values(res ?? {})[0];
      if (!r?.success || !r.tracking) throw new CarrierError(`Yalidine a refusé le colis${r?.message ? ` : ${String(r.message).slice(0, 160)}` : "."}`);
      return { trackingNumber: r.tracking, labelUrl: typeof r.label === "string" ? r.label : null };
    },
    async parcelStatus(tracking) {
      const res = (await call(`/parcels/${encodeURIComponent(tracking)}`, "GET")) as { data?: { last_status?: string }[] };
      const label = String(res?.data?.[0]?.last_status ?? "");
      return { status: mapYalidineStatus(label), label };
    },
  };
}
