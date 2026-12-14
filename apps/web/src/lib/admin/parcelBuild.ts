import type { Parcel } from "@/lib/shipping/types";
import type { CarrierStatus } from "@/lib/shipping/types";

/** Commande telle que lue en base, réduite à ce qu'il faut pour créer le colis. */
export interface ParcelOrder {
  number: string;
  totalMinor: number;
  currency: string;
  shippingAddress: unknown;
  deliveryMethod: { code: string; provider: string } | null;
  items: { quantity: number; product: { names: unknown } }[];
  payments: { paymentMethod: { code: string } }[];
}

/**
 * Colis à envoyer au transporteur à partir d'une commande (fonction pure, testée).
 * Le montant à encaisser est le total si le client paie à la livraison, sinon 0.
 */
export function parcelFromOrder(o: ParcelOrder, fromWilayaCode: string): Parcel {
  const a = (o.shippingAddress ?? {}) as { recipient?: { fullName?: string; phone?: string }; wilaya?: string; commune?: string; note?: string };
  const cod = o.payments.length === 0 || o.payments.some((p) => p.paymentMethod.code === "cod");
  const productList = o.items
    .map((i) => {
      const n = i.product.names as Record<string, string> | null;
      return `${i.quantity} x ${n?.fr ?? n?.en ?? "Article"}`;
    })
    .join(", ")
    .slice(0, 250);
  return {
    orderNumber: o.number,
    recipient: { fullName: a.recipient?.fullName ?? "", phone: a.recipient?.phone ?? "" },
    destination: {
      wilayaCode: a.wilaya ?? "",
      commune: a.commune ?? "",
      address: (a.note ?? "").trim().slice(0, 250),
      toDesk: !!o.deliveryMethod?.code.endsWith("_desk"),
    },
    codAmountMinor: cod ? o.totalMinor : 0,
    currency: o.currency,
    quantity: o.items.reduce((s, i) => s + i.quantity, 0),
    productList,
    fromWilayaCode,
  };
}

/**
 * Nouvel état de la commande d'après l'état du colis, ou null s'il ne change pas.
 * On n'avance que dans le bon sens : une commande annulée ou déjà livrée ne bouge plus.
 */
export function nextOrderStatus(current: string, carrier: CarrierStatus): "SHIPPED" | "DELIVERED" | "RETURNED" | null {
  if (current !== "CONFIRMED" && current !== "SHIPPED") return null;
  if (carrier === "delivered") return "DELIVERED";
  if (carrier === "returned") return "RETURNED";
  if (carrier === "in_transit" && current === "CONFIRMED") return "SHIPPED";
  return null;
}
