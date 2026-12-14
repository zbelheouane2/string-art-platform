import type { Prisma } from "@/generated/prisma/client";
import { confirmationLink } from "@/lib/admin/orderConfirmation";
import { trackingLink } from "@/lib/admin/trackingMessage";
import { setOrderStatusAction, setTrackingAction } from "../actions";
import { STATUS_FR } from "../AdminShell";

export type AdminOrder = Prisma.OrderGetPayload<{
  include: { customer: true; deliveryMethod: true; items: { include: { product: true } }; payments: { include: { paymentMethod: true } } };
}>;

export type OrderAddress = {
  recipient?: { fullName?: string; phone?: string };
  wilaya?: string;
  commune?: string;
  note?: string;
  gift?: { message?: string; buyerEmail?: string | null } | null;
};

/** Personne à joindre : l'acheteur pour un cadeau (le destinataire ne doit pas forcément savoir), sinon le destinataire. */
export function orderContact(o: AdminOrder) {
  const a = o.shippingAddress as OrderAddress;
  return a.gift ? { fullName: o.customer.fullName, phone: o.customer.phone ?? "" } : { fullName: a.recipient?.fullName ?? "", phone: a.recipient?.phone ?? "" };
}

/**
 * Actions sur une commande selon son état : confirmation WhatsApp, numéro de
 * colis, suivi WhatsApp et changement d'état. Partagé par la liste et la fiche.
 */
export function OrderActions({ order: o, carrier, back }: { order: AdminOrder; carrier: { name: string; trackingUrl: string | null } | undefined; back: string }) {
  const a = o.shippingAddress as OrderAddress;
  const contact = orderContact(o);
  const waLink =
    o.status === "PENDING"
      ? confirmationLink({
          number: o.number,
          locale: o.customer.locale,
          ...contact,
          items: o.items.map((i) => ({ quantity: i.quantity, names: i.product.names as Record<string, string> })),
          totalMinor: o.totalMinor,
          currency: o.currency,
          deliveryPending: o.deliveryFeeMinor === null,
          wilaya: a.wilaya ?? "",
          giftRecipient: a.gift ? (a.recipient?.fullName ?? null) : null,
        })
      : null;
  // Colis parti : message de suivi (numéro de colis et lien de la société), même destinataire que la confirmation.
  const trackLink =
    o.status === "SHIPPED"
      ? trackingLink({
          number: o.number,
          locale: o.customer.locale,
          ...contact,
          carrierName: carrier?.name ?? null,
          trackingNumber: o.trackingNumber,
          trackingUrl: carrier?.trackingUrl ?? null,
          cashOnDelivery: o.payments.some((p) => p.paymentMethod.code === "cod"),
          giftRecipient: a.gift ? (a.recipient?.fullName ?? null) : null,
        })
      : null;
  return (
    <>
      {o.status === "PENDING" && (
        <div className="a-confirm">
          {waLink ? (
            <a className="a-btn a-btn-sm a-btn-wa" href={waLink} target="_blank" rel="noopener noreferrer">
              Confirmer sur WhatsApp
            </a>
          ) : (
            <span className="a-muted">Numéro WhatsApp invalide</span>
          )}
          <form action={setOrderStatusAction}>
            <input type="hidden" name="number" value={o.number} />
            <input type="hidden" name="status" value="CONFIRMED" />
            <input type="hidden" name="back" value={back} />
            <button type="submit" className="a-btn a-btn-sm a-btn-ghost">
              Marquer confirmée
            </button>
          </form>
        </div>
      )}
      {(o.status === "CONFIRMED" || o.status === "SHIPPED") && (
        <form action={setTrackingAction} className="a-inline a-tracking">
          <input type="hidden" name="number" value={o.number} />
          <input type="hidden" name="back" value={back} />
          <label className="visually-hidden" htmlFor={`tr-${o.number}`}>
            Numéro de colis de {o.number}
          </label>
          <input id={`tr-${o.number}`} name="tracking" className="a-input a-input-sm" dir="ltr" defaultValue={o.trackingNumber ?? ""} placeholder="N° de colis" maxLength={40} />
          <button type="submit" className="a-btn a-btn-sm a-btn-ghost">
            Enregistrer
          </button>
        </form>
      )}
      {o.status === "SHIPPED" && (
        <div className="a-confirm">
          {trackLink ? (
            <a className="a-btn a-btn-sm a-btn-wa" href={trackLink} target="_blank" rel="noopener noreferrer">
              Envoyer le suivi sur WhatsApp
            </a>
          ) : (
            <span className="a-muted">Numéro WhatsApp invalide</span>
          )}
        </div>
      )}
      <form action={setOrderStatusAction} className="a-inline">
        <input type="hidden" name="number" value={o.number} />
        <input type="hidden" name="back" value={back} />
        <label className="visually-hidden" htmlFor={`st-${o.number}`}>
          État de {o.number}
        </label>
        <select id={`st-${o.number}`} name="status" defaultValue={o.status} className="a-input a-input-sm">
          {Object.entries(STATUS_FR).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <button type="submit" className="a-btn a-btn-sm">
          OK
        </button>
      </form>
    </>
  );
}
