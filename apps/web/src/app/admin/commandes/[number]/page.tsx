import Link from "next/link";
import { notFound } from "next/navigation";
import { OWNER_UID, requireAdmin } from "@/lib/admin/auth";
import { ACTION_FR, who } from "@/lib/admin/auditLabels";
import { isErasedAddress } from "@/lib/admin/erasure";
import { RISK_FR } from "@/lib/admin/risk";
import { orderPhones, riskForOrder } from "@/lib/admin/riskData";
import { WILAYAS, wilayaName } from "@/config/wilayas";
import { db } from "@/lib/db";
import { addOrderNoteAction, blockPhoneAction, deleteOrderNoteAction, linkCodeAction, unblockPhoneAction, unlinkCodeAction, updateOrderAction } from "../../_actions/orders";
import { AdminShell, Flash, STATUS_FR, da, dateFr } from "../../AdminShell";
import { EraseCustomer } from "../../_ui/EraseCustomer";
import { OrderActions, orderContact, type OrderAddress } from "../../_ui/OrderActions";
import { portraitStates } from "@/lib/admin/portraitData";
import { getSetting } from "@/lib/settings";
import { providerFor } from "@/lib/shipping";
import { createParcelAction } from "../../_actions/shipping";
import { sendOrderWhatsappAction } from "../../_actions/whatsapp";
import { whatsappReady } from "@/lib/notify/whatsappCloud";
import { STAGE_FR, portraitStage, reviewRequestLink, weavingPercent } from "@/lib/admin/portraitFollowUp";

export const dynamic = "force-dynamic";

const WA_STATUS_FR: Record<string, string> = { sent: "envoyé", delivered: "reçu", read: "lu", failed: "échec de remise" };

/** Détail lisible d'une ligne du journal pour l'historique de la commande. */
function historyDetail(action: string, meta: unknown): string {
  const m = (meta ?? {}) as { kind?: string; action?: string; status?: string; fields?: string[]; tracking?: string | null; totalMinor?: number; sheet?: string };
  if (action === "order.status" && m.status) return `→ ${STATUS_FR[m.status] ?? m.status}`;
  if (action === "order.edit" && m.fields) return `${m.fields.join(", ")}${typeof m.totalMinor === "number" ? ` · nouveau total ${da(m.totalMinor)}` : ""}`;
  if (action === "order.whatsapp_sent") return m.kind === "tracking" ? "suivi du colis" : "demande de confirmation";
  if (action === "order.whatsapp_reply") return m.action === "confirm" ? "Oui" : m.action === "cancel" ? "Annuler" : "message libre";
  if (action === "order.parcel_created") return m.tracking ? `n° ${m.tracking}` : "";
  if (action === "order.tracking") return m.tracking ? `n° ${m.tracking}` : "retiré";
  if (action === "order.created" && typeof m.totalMinor === "number") return `${da(m.totalMinor)}${m.sheet === "sent" ? " · envoyée dans la Google Sheet" : m.sheet === "failed" ? " · envoi Google Sheet échoué" : ""}`;
  return "";
}

/** Fiche d'une commande : client, articles, risque, notes internes, historique et corrections. */
export default async function OrderPage({ params, searchParams }: { params: Promise<{ number: string }>; searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const me = await requireAdmin("orders");
  const { number } = await params;
  const q = await searchParams;
  if (!/^DK-[0-9A-Z]{6}$/.test(number)) notFound();
  const o = await db().order.findUnique({
    where: { number },
    include: { customer: true, deliveryMethod: true, items: { include: { product: true }, orderBy: { unitPriceMinor: "desc" } }, payments: { include: { paymentMethod: true } }, notes: { orderBy: { createdAt: "asc" } }, whatsappMessages: { orderBy: { createdAt: "asc" } } },
  });
  if (!o) notFound();
  const a = o.shippingAddress as OrderAddress;
  const erased = isErasedAddress(a);
  const phones = orderPhones(o);
  const [carriers, risk, history, blocked, others, portraits, reviewed] = await Promise.all([
    db().carrier.findMany(),
    riskForOrder(number),
    db().auditLog.findMany({ where: { target: number, action: { startsWith: "order." } }, orderBy: { createdAt: "asc" }, take: 100 }),
    phones.length ? db().blockedPhone.findFirst({ where: { phone: { in: phones } } }) : null,
    phones.length
      ? db().order.findMany({
          where: { id: { not: o.id }, OR: [{ customer: { phone: { in: phones } } }, ...phones.map((p) => ({ shippingAddress: { path: ["recipient", "phone"], equals: p } }))] },
          select: { number: true, status: true, createdAt: true, totalMinor: true },
          orderBy: { createdAt: "desc" },
          take: 20,
        })
      : [],
    portraitStates({ orderIds: [o.id] }),
    db().customerReview.count({ where: { orderNumber: number } }),
  ]);
  const carrier = carriers.find((c) => c.code === o.deliveryMethod?.provider);
  const provider = o.deliveryMethod ? providerFor(o.deliveryMethod.provider, (await getSetting("carrierApi"))[o.deliveryMethod.provider]) : null;
  const canCreateParcel = !!provider && o.status === "CONFIRMED" && !o.trackingNumber && !o.deliveryMethod?.code.endsWith("_desk");
  const wa = await getSetting("whatsapp");
  const waKind = erased ? null : o.status === "PENDING" && whatsappReady(wa, "confirmation") ? "confirmation" : o.status === "SHIPPED" && o.trackingNumber && whatsappReady(wa, "tracking") ? "tracking" : null;
  const back = `/admin/commandes/${o.number}`;
  const editable = !erased && (o.status === "PENDING" || o.status === "CONFIRMED");
  const itemsMinor = o.items.reduce((s, i) => s + i.unitPriceMinor * i.quantity, 0);
  const payment = o.payments[0]?.paymentMethod.code;
  // Demande d'avis : commande livrée ou portrait terminé, et pas encore d'avis.
  const finished = portraits.some((p) => portraitStage(p) === "finished");
  const contact = orderContact(o);
  const reviewLink = !erased && reviewed === 0 && (finished || o.status === "DELIVERED") ? reviewRequestLink({ number: o.number, locale: o.customer.locale, ...contact, finished }) : null;

  return (
    <AdminShell title={`Commande ${o.number}`} current="/admin/commandes" lead={<>Passée le {dateFr(o.createdAt)} · <Link href="/admin/commandes">← toutes les commandes</Link></>}>
      <Flash ok={q.ok} error={q.erreur} />

      <div className="a-order-grid">
        <section className="a-card a-stack" aria-labelledby="o-state">
          <h2 id="o-state">
            État : <span className={`a-status a-status-${o.status.toLowerCase()}`}>{STATUS_FR[o.status]}</span>
          </h2>
          <OrderActions order={o} carrier={carrier} back={back} />
          {canCreateParcel && (
            <form action={createParcelAction}>
              <input type="hidden" name="number" value={o.number} />
              <button type="submit" className="a-btn a-btn-sm">
                Créer le colis chez {carrier?.name ?? o.deliveryMethod?.provider}
              </button>
            </form>
          )}
          {waKind && (
            <form action={sendOrderWhatsappAction}>
              <input type="hidden" name="number" value={o.number} />
              <input type="hidden" name="kind" value={waKind} />
              <button type="submit" className="a-btn a-btn-sm a-btn-wa">
                {waKind === "confirmation" ? "Envoyer la demande de confirmation (WhatsApp Business)" : "Envoyer le suivi (WhatsApp Business)"}
              </button>
            </form>
          )}
          {o.whatsappMessages.length > 0 && (
            <ul className="a-list a-small" aria-label="Messages WhatsApp Business">
              {o.whatsappMessages.map((m) => (
                <li key={m.id}>
                  WhatsApp {m.kind === "tracking" ? "suivi" : "confirmation"} · {dateFr(m.createdAt)} · {WA_STATUS_FR[m.status] ?? m.status}
                  {m.reply && <> · réponse : {m.reply === "confirm" ? "Oui" : m.reply === "cancel" ? "Annuler" : `« ${m.reply} »`}</>}
                </li>
              ))}
            </ul>
          )}
        </section>

        {risk && (
          <section className={`a-card a-stack a-risk-card a-risk-card-${risk.level}`} aria-labelledby="o-risk">
            <h2 id="o-risk">{RISK_FR[risk.level]}</h2>
            {risk.reasons.length ? (
              <ul className="a-reasons">
                {risk.reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            ) : (
              <p className="a-muted">Aucun signal particulier.</p>
            )}
            {!erased &&
              phones.length > 0 &&
              (blocked ? (
                <form action={unblockPhoneAction}>
                  <input type="hidden" name="number" value={o.number} />
                  <p className="a-small">Sur liste noire depuis le {dateFr(blocked.createdAt)}{blocked.reason ? ` : ${blocked.reason}` : ""}.</p>
                  <button type="submit" className="a-btn a-btn-sm a-btn-ghost">
                    Retirer de la liste noire
                  </button>
                </form>
              ) : (
                <details>
                  <summary>Mettre ce numéro sur liste noire</summary>
                  <form action={blockPhoneAction} className="a-stack">
                    <input type="hidden" name="number" value={o.number} />
                    <label className="a-field">
                      <span>Raison (facultatif, visible dans l&apos;admin seulement)</span>
                      <input name="reason" className="a-input" maxLength={200} placeholder="Colis refusé deux fois" />
                    </label>
                    <div>
                      <button type="submit" className="a-btn a-btn-sm">
                        Mettre sur liste noire
                      </button>
                    </div>
                  </form>
                </details>
              ))}
          </section>
        )}
      </div>

      <div className="a-order-grid">
        <section className="a-card a-stack" aria-labelledby="o-client">
          <h2 id="o-client">Client et livraison</h2>
          {erased ? (
            <p className="a-tag">Données effacées à la demande du client</p>
          ) : (
            <dl className="a-dl">
              <dt>{a.gift ? "Destinataire" : "Client"}</dt>
              <dd>
                {a.recipient?.fullName} · <a href={`tel:${a.recipient?.phone}`}>{a.recipient?.phone}</a>
              </dd>
              {a.gift && (
                <>
                  <dt>Acheteur (cadeau)</dt>
                  <dd>
                    {o.customer.fullName} · <a href={`tel:${o.customer.phone}`}>{o.customer.phone}</a>
                    {a.gift.buyerEmail && <> · {a.gift.buyerEmail}</>}
                  </dd>
                  {a.gift.message && (
                    <>
                      <dt>Message cadeau</dt>
                      <dd>{a.gift.message}</dd>
                    </>
                  )}
                </>
              )}
              <dt>Adresse</dt>
              <dd>
                {a.wilaya} - {wilayaName(a.wilaya ?? "", "fr")}, {a.commune}
              </dd>
              <dt>Livraison</dt>
              <dd>
                {carrier?.name ?? o.deliveryMethod?.provider} · {o.deliveryMethod?.code.endsWith("_desk") ? "bureau" : "domicile"}
                {o.trackingNumber && <> · colis {o.trackingNumber}</>}
              </dd>
              <dt>Paiement</dt>
              <dd>{payment === "cod" ? "À la livraison" : (payment ?? "—")}</dd>
              <dt>Langue</dt>
              <dd>{{ fr: "Français", en: "Anglais", ar: "Arabe" }[o.customer.locale] ?? o.customer.locale}</dd>
              {a.note && (
                <>
                  <dt>Note du client</dt>
                  <dd>{a.note}</dd>
                </>
              )}
            </dl>
          )}
          {!erased && me.uid === OWNER_UID && <EraseCustomer number={o.number} back="commandes" />}
        </section>

        <section className="a-card a-stack" aria-labelledby="o-items">
          <h2 id="o-items">Articles</h2>
          <table className="a-table a-table-compact">
            <tbody>
              {o.items.map((i) => (
                <tr key={i.id}>
                  <td>
                    {i.quantity} × {(i.product.names as { fr?: string }).fr}
                  </td>
                  <td className="a-num">{da(i.unitPriceMinor * i.quantity)}</td>
                </tr>
              ))}
              <tr>
                <td>Articles</td>
                <td className="a-num">{da(itemsMinor)}</td>
              </tr>
              {o.discountMinor > 0 && (
                <tr>
                  <td>Remise {o.promoCode}</td>
                  <td className="a-num">− {da(o.discountMinor)}</td>
                </tr>
              )}
              <tr>
                <td>Livraison</td>
                <td className="a-num">{o.deliveryFeeMinor === null ? "à confirmer" : da(o.deliveryFeeMinor)}</td>
              </tr>
              <tr>
                <th scope="row">Total</th>
                <td className="a-num">
                  <strong>{da(o.totalMinor)}</strong>
                </td>
              </tr>
            </tbody>
          </table>
        </section>
      </div>

      <section className="a-card a-stack" aria-labelledby="o-portrait">
        <h2 id="o-portrait">Portrait du client</h2>
        {portraits.length === 0 ? (
          <p className="a-muted">Aucun code relié. Saisissez le code d&apos;activation glissé dans le colis pour suivre le portrait du client.</p>
        ) : (
          <ul className="a-list">
            {portraits.map((p) => {
              const pct = weavingPercent(p);
              return (
                <li key={p.code} className="a-inline">
                  <span>
                    <code>{p.code}</code> · {STAGE_FR[portraitStage(p)]}
                    {pct !== null && portraitStage(p) === "weaving" && ` (${pct} %)`}
                    {p.chosen?.guideDoneAt && ` le ${dateFr(p.chosen.guideDoneAt)}`}
                  </span>
                  <form action={unlinkCodeAction}>
                    <input type="hidden" name="number" value={o.number} />
                    <input type="hidden" name="code" value={p.code} />
                    <button type="submit" className="a-link-btn">
                      Détacher
                    </button>
                  </form>
                </li>
              );
            })}
          </ul>
        )}
        <form action={linkCodeAction} className="a-inline">
          <input type="hidden" name="number" value={o.number} />
          <label className="visually-hidden" htmlFor="link-code">
            Code d&apos;activation du colis
          </label>
          <input id="link-code" name="code" className="a-input a-input-sm" dir="ltr" placeholder="XXXX-XXXX" maxLength={12} autoComplete="off" />
          <button type="submit" className="a-btn a-btn-sm a-btn-ghost">
            Relier le code
          </button>
        </form>
        {reviewLink && (
          <p>
            <a className="a-btn a-btn-sm a-btn-wa" href={reviewLink} target="_blank" rel="noopener noreferrer">
              Demander un avis sur WhatsApp
            </a>{" "}
            <span className="a-muted a-small">{finished ? "Portrait terminé : c'est le bon moment." : "Commande livrée."}</span>
          </p>
        )}
        {reviewed > 0 && <p className="a-muted a-small">Le client a déjà laissé un avis.</p>}
      </section>

      <section className="a-card a-stack" aria-labelledby="o-notes">
        <h2 id="o-notes">Notes internes</h2>
        <p className="a-muted a-small">Visibles seulement dans l&apos;admin (jamais par le client).</p>
        {o.notes.length > 0 && (
          <ul className="a-notes">
            {o.notes.map((n) => (
              <li key={n.id}>
                <p className="a-note-body">{n.body}</p>
                <p className="a-muted a-small a-inline">
                  {who(n.author)} · {dateFr(n.createdAt)}
                  {(me.role === "ADMIN" || n.author === me.actor) && (
                    <form action={deleteOrderNoteAction}>
                      <input type="hidden" name="number" value={o.number} />
                      <input type="hidden" name="id" value={n.id} />
                      <button type="submit" className="a-link-btn">
                        Retirer
                      </button>
                    </form>
                  )}
                </p>
              </li>
            ))}
          </ul>
        )}
        <form action={addOrderNoteAction} className="a-stack">
          <input type="hidden" name="number" value={o.number} />
          <label className="a-field">
            <span>Nouvelle note</span>
            <textarea name="body" className="a-input" rows={2} maxLength={1000} required placeholder="Client rappelé, ne répond pas : rappeler demain matin" />
          </label>
          <div>
            <button type="submit" className="a-btn a-btn-sm">
              Ajouter la note
            </button>
          </div>
        </form>
      </section>

      {editable && (
        <details className="a-card">
          <summary>
            <strong>Modifier la commande</strong>
          </summary>
          <form action={updateOrderAction} className="a-stack a-edit-form">
            <input type="hidden" name="number" value={o.number} />
            <div className="a-grid-2">
              <label className="a-field">
                <span>Nom du {a.gift ? "destinataire" : "client"}</span>
                <input name="fullName" className="a-input" defaultValue={a.recipient?.fullName ?? ""} required minLength={3} maxLength={80} />
              </label>
              <label className="a-field">
                <span>Téléphone</span>
                <input name="phone" className="a-input" dir="ltr" inputMode="tel" defaultValue={a.recipient?.phone ?? ""} required />
              </label>
              <label className="a-field">
                <span>Wilaya</span>
                <select name="wilaya" className="a-input" defaultValue={a.wilaya}>
                  {WILAYAS.map((w) => (
                    <option key={w.code} value={w.code}>
                      {w.code} - {w.fr}
                    </option>
                  ))}
                </select>
              </label>
              <label className="a-field">
                <span>Commune</span>
                <input name="commune" className="a-input" defaultValue={a.commune ?? ""} required maxLength={80} />
              </label>
              <label className="a-field">
                <span>Frais de livraison (DA, vide si à confirmer)</span>
                <input name="fee" className="a-input" inputMode="numeric" pattern="\d*" defaultValue={o.deliveryFeeMinor === null ? "" : String(o.deliveryFeeMinor / 100)} />
              </label>
            </div>
            <label className="a-field">
              <span>Note du client</span>
              <textarea name="note" className="a-input" rows={2} maxLength={300} defaultValue={a.note ?? ""} />
            </label>
            {o.status === "PENDING" ? (
              <fieldset className="a-stack">
                <legend>Quantités</legend>
                {o.items.map((i) => (
                  <label key={i.id} className="a-field a-field-inline">
                    <span>{(i.product.names as { fr?: string }).fr}</span>
                    <input name={`qty_${i.id}`} type="number" className="a-input a-input-sm" min={i.product.kind === "KIT" ? 1 : 0} max={20} defaultValue={i.quantity} />
                  </label>
                ))}
                <p className="a-muted a-small">0 retire une option. La remise déjà accordée est gardée.</p>
              </fieldset>
            ) : (
              <p className="a-muted a-small">Commande confirmée : les quantités ne se changent plus (le stock a déjà été retiré). Annulez-la et faites-en une nouvelle si besoin.</p>
            )}
            <div>
              <button type="submit" className="a-btn">
                Enregistrer les modifications
              </button>
            </div>
          </form>
        </details>
      )}

      <section className="a-card a-stack" aria-labelledby="o-history">
        <h2 id="o-history">Historique</h2>
        <ol className="a-history">
          {history.length === 0 && <li>{dateFr(o.createdAt)} · Commande passée</li>}
          {history.map((h) => (
            <li key={h.id}>
              <span className="a-muted">{dateFr(h.createdAt)}</span> · {ACTION_FR[h.action] ?? h.action} {historyDetail(h.action, h.meta)} <span className="a-muted">· {who(h.actor)}</span>
            </li>
          ))}
        </ol>
      </section>

      {others.length > 0 && (
        <section className="a-card a-stack" aria-labelledby="o-others">
          <h2 id="o-others">Autres commandes de ce numéro</h2>
          <ul className="a-list">
            {others.map((x) => (
              <li key={x.number}>
                <Link href={`/admin/commandes/${x.number}`}>{x.number}</Link> · {dateFr(x.createdAt)} · {da(x.totalMinor)} · <span className={`a-status a-status-${x.status.toLowerCase()}`}>{STATUS_FR[x.status]}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </AdminShell>
  );
}
