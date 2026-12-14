import { describe, expect, it } from "vitest";
import { nextOrderStatus, parcelFromOrder, type ParcelOrder } from "@/lib/admin/parcelBuild";
import { carrierApiSchema } from "@/lib/settingsSchemas";
import { providerFor } from "@/lib/shipping";
import { localPhone, splitName } from "@/lib/shipping/http";
import { CarrierError, type FetchLike } from "@/lib/shipping/types";
import { mapYalidineStatus, yalidineParcelBody, yalidineProvider, YALIDINE_BASE } from "@/lib/shipping/yalidine";
import { mapZrStatus, zrExpressProvider, ZR_BASE, ZR_PATHS } from "@/lib/shipping/zrexpress";

const order: ParcelOrder = {
  number: "DK-ABC123",
  totalMinor: 590_000,
  currency: "DZD",
  shippingAddress: { recipient: { fullName: "Amina Ben Salah", phone: "+213551234567" }, wilaya: "16", commune: "Bab Ezzouar", note: "près de la poste" },
  deliveryMethod: { code: "yalidine_home", provider: "yalidine" },
  items: [{ quantity: 1, product: { names: { fr: "Kit portrait", en: "Portrait kit" } } }],
  payments: [{ paymentMethod: { code: "cod" } }],
};

type Call = { url: string; method: string; headers: Record<string, string>; body?: string };
function fakeFetch(reply: (c: Call) => { status?: number; json?: unknown; throws?: boolean }) {
  const calls: Call[] = [];
  const f: FetchLike = async (url, init) => {
    const c = { url, method: init.method, headers: init.headers, body: init.body };
    calls.push(c);
    const r = reply(c);
    if (r.throws) throw new Error("réseau");
    const status = r.status ?? 200;
    return { ok: status < 400, status, json: async () => r.json ?? {}, text: async () => JSON.stringify(r.json ?? {}) };
  };
  return { f, calls };
}

const account = { enabled: true, apiId: "id1234", apiToken: "tok5678", fromWilaya: "16", lastTestAt: null, lastTestOk: null, lastSyncAt: null };

describe("colis à partir d'une commande", () => {
  it("reprend destinataire, adresse, contenu et montant à encaisser", () => {
    const p = parcelFromOrder(order, "16");
    expect(p.recipient).toEqual({ fullName: "Amina Ben Salah", phone: "+213551234567" });
    expect(p.destination).toEqual({ wilayaCode: "16", commune: "Bab Ezzouar", address: "près de la poste", toDesk: false });
    expect(p.codAmountMinor).toBe(590_000);
    expect(p.productList).toBe("1 x Kit portrait");
    expect(p.quantity).toBe(1);
  });
  it("rien à encaisser si la commande est déjà payée", () => {
    expect(parcelFromOrder({ ...order, payments: [{ paymentMethod: { code: "card" } }] }, "16").codAmountMinor).toBe(0);
  });
  it("repère le retrait au bureau", () => {
    expect(parcelFromOrder({ ...order, deliveryMethod: { code: "yalidine_desk", provider: "yalidine" } }, "16").destination.toDesk).toBe(true);
  });
  it("noms et téléphones au format des transporteurs", () => {
    expect(splitName("Amina Ben Salah")).toEqual({ first: "Amina", last: "Ben Salah" });
    expect(splitName("Amina")).toEqual({ first: "Amina", last: "Amina" });
    expect(localPhone("+213 551 23 45 67")).toBe("0551234567");
    expect(localPhone("0551234567")).toBe("0551234567");
  });
});

describe("état de la commande d'après le colis", () => {
  it("avance seulement dans le bon sens", () => {
    expect(nextOrderStatus("CONFIRMED", "in_transit")).toBe("SHIPPED");
    expect(nextOrderStatus("SHIPPED", "in_transit")).toBeNull();
    expect(nextOrderStatus("SHIPPED", "delivered")).toBe("DELIVERED");
    expect(nextOrderStatus("CONFIRMED", "returned")).toBe("RETURNED");
    expect(nextOrderStatus("CONFIRMED", "preparing")).toBeNull();
    expect(nextOrderStatus("CANCELLED", "delivered")).toBeNull();
    expect(nextOrderStatus("DELIVERED", "returned")).toBeNull();
  });
  it("comprend les libellés des transporteurs", () => {
    expect(mapYalidineStatus("Livré")).toBe("delivered");
    expect(mapYalidineStatus("Retourné au vendeur")).toBe("returned");
    expect(mapYalidineStatus("Retour vers vendeur")).toBe("returned");
    expect(mapYalidineStatus("En préparation")).toBe("preparing");
    expect(mapYalidineStatus("Sorti en livraison")).toBe("in_transit");
    expect(mapYalidineStatus("")).toBe("unknown");
    expect(mapZrStatus("Livré")).toBe("delivered");
    expect(mapZrStatus("Non livré")).toBe("in_transit");
    expect(mapZrStatus("Retourné")).toBe("returned");
  });
});

describe("Yalidine", () => {
  it("envoie le colis avec les en-têtes du compte et lit le numéro de suivi", async () => {
    const { f, calls } = fakeFetch(() => ({ json: { "DK-ABC123": { success: true, tracking: "yal-ABCDEF", label: "https://x/label.pdf" } } }));
    const r = await yalidineProvider({ apiId: "id1234", apiToken: "tok5678" }, f).createParcel(parcelFromOrder(order, "16"));
    expect(r).toEqual({ trackingNumber: "yal-ABCDEF", labelUrl: "https://x/label.pdf" });
    expect(calls[0].url).toBe(`${YALIDINE_BASE}/parcels/`);
    expect(calls[0].method).toBe("POST");
    expect(calls[0].headers["X-API-ID"]).toBe("id1234");
    expect(calls[0].headers["X-API-TOKEN"]).toBe("tok5678");
    const body = JSON.parse(calls[0].body!)[0];
    expect(body).toMatchObject({ order_id: "DK-ABC123", firstname: "Amina", familyname: "Ben Salah", contact_phone: "0551234567", to_wilaya_name: "Alger", to_commune_name: "Bab Ezzouar", from_wilaya_name: "Alger", price: 5900, is_stopdesk: false });
  });
  it("refus du colis : message lisible", async () => {
    const { f } = fakeFetch(() => ({ json: { "DK-ABC123": { success: false, message: "commune inconnue" } } }));
    await expect(yalidineProvider({ apiId: "a1234", apiToken: "b1234" }, f).createParcel(parcelFromOrder(order, "16"))).rejects.toThrow(/commune inconnue/);
  });
  it("identifiants refusés, panne réseau", async () => {
    const p401 = yalidineProvider({ apiId: "a1234", apiToken: "b1234" }, fakeFetch(() => ({ status: 401 })).f);
    await expect(p401.testConnection!()).rejects.toThrow(/refuse les identifiants/);
    const down = yalidineProvider({ apiId: "a1234", apiToken: "b1234" }, fakeFetch(() => ({ throws: true })).f);
    await expect(down.testConnection!()).rejects.toBeInstanceOf(CarrierError);
  });
  it("retrait au bureau : création à la main", async () => {
    const { f, calls } = fakeFetch(() => ({}));
    const desk = parcelFromOrder({ ...order, deliveryMethod: { code: "yalidine_desk", provider: "yalidine" } }, "16");
    await expect(yalidineProvider({ apiId: "a1234", apiToken: "b1234" }, f).createParcel(desk)).rejects.toThrow(/à la main/);
    expect(calls).toHaveLength(0);
  });
  it("lit le dernier état du colis", async () => {
    const { f, calls } = fakeFetch(() => ({ json: { data: [{ last_status: "Livré" }] } }));
    expect(await yalidineProvider({ apiId: "a1234", apiToken: "b1234" }, f).parcelStatus!("yal-ABCDEF")).toEqual({ status: "delivered", label: "Livré" });
    expect(calls[0].url).toBe(`${YALIDINE_BASE}/parcels/yal-ABCDEF`);
  });
  it("le corps ne contient pas de wilaya inconnue", () => {
    expect(yalidineParcelBody(parcelFromOrder(order, "")).from_wilaya_name).toBe("");
  });
});

describe("ZR Express", () => {
  it("en-têtes X-Tenant / X-Api-Key, numéro de suivi lu", async () => {
    const { f, calls } = fakeFetch(() => ({ json: { parcels: [{ trackingNumber: "ZR123" }] } }));
    const r = await zrExpressProvider({ apiId: "tenant1", apiToken: "key12345" }, f).createParcel(parcelFromOrder({ ...order, deliveryMethod: { code: "zrexpress_home", provider: "zrexpress" } }, "16"));
    expect(r.trackingNumber).toBe("ZR123");
    expect(calls[0].url).toBe(ZR_BASE + ZR_PATHS.create);
    expect(calls[0].headers["X-Tenant"]).toBe("tenant1");
    expect(calls[0].headers["X-Api-Key"]).toBe("key12345");
  });
  it("refuse au-delà du plafond d'encaissement", async () => {
    const { f } = fakeFetch(() => ({}));
    await expect(zrExpressProvider({ apiId: "t1234", apiToken: "k1234" }, f).createParcel(parcelFromOrder({ ...order, totalMinor: 20_000_000 }, "16"))).rejects.toThrow(/150/);
  });
});

describe("choix de l'adaptateur", () => {
  it("seulement si la société a une API, un compte actif et des identifiants", () => {
    expect(providerFor("yalidine", account)?.id).toBe("yalidine");
    expect(providerFor("zrexpress", account)?.id).toBe("zrexpress");
    expect(providerFor("yalidine", { ...account, enabled: false })).toBeNull();
    expect(providerFor("yalidine", { ...account, apiToken: "" })).toBeNull();
    expect(providerFor("autre", account)).toBeNull();
    expect(providerFor("yalidine", undefined)).toBeNull();
  });
  it("schéma du réglage", () => {
    expect(carrierApiSchema.safeParse({ yalidine: account }).success).toBe(true);
    expect(carrierApiSchema.safeParse({ yalidine: { ...account, fromWilaya: "Alger" } }).success).toBe(false);
  });
});
