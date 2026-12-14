"use client";

import { useActionState, useState } from "react";
import { createManualOrderAction } from "../_actions/orders";

interface Props {
  kit: { name: string; price: string; priceMinor: number; soldOut: boolean };
  accessories: { slug: string; name: string; price: string; priceMinor: number }[];
  modes: { code: string; label: string }[];
  rates: Record<string, Record<string, number>>;
  wilayas: { code: string; name: string; communes: string[] }[];
  sources: { value: string; label: string }[];
}

const da = (minor: number) => `${new Intl.NumberFormat("fr").format(minor / 100)} DA`;

/** Formulaire de saisie manuelle : communes de la wilaya choisie et total calculé en direct (le serveur recalcule tout). */
export function ManualOrderForm({ kit, accessories, modes, rates, wilayas, sources }: Props) {
  const [error, action, pending] = useActionState(createManualOrderAction, null);
  const [wilaya, setWilaya] = useState("");
  const [mode, setMode] = useState(modes[0]?.code ?? "");
  const [qty, setQty] = useState(1);
  const [opts, setOpts] = useState<Record<string, number>>({});
  const [fee, setFee] = useState("");
  const grid = wilaya ? rates[mode]?.[wilaya] : undefined;
  const feeMinor = fee !== "" && /^\d+$/.test(fee) ? Number(fee) * 100 : (grid ?? null);
  const total = kit.priceMinor * qty + accessories.reduce((s, a) => s + a.priceMinor * (opts[a.slug] ?? 0), 0) + (feeMinor ?? 0);
  const communes = wilayas.find((w) => w.code === wilaya)?.communes ?? [];

  return (
    <form action={action} className="a-card a-stack">
      {kit.soldOut && <p className="a-flash a-flash-error">Le kit est marqué en rupture sur le site. La commande sera quand même enregistrée.</p>}
      {error && (
        <p className="a-flash a-flash-error" role="alert">
          {error}
        </p>
      )}
      <div className="a-grid-2">
        <label className="a-field">
          <span>D&apos;où vient la commande ?</span>
          <select name="source" className="a-input" required defaultValue="">
            <option value="" disabled>
              Choisir…
            </option>
            {sources.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="a-field">
          <span>Nom et prénom</span>
          <input name="fullName" className="a-input" required minLength={3} maxLength={80} autoComplete="off" />
        </label>
        <label className="a-field">
          <span>Téléphone mobile</span>
          <input name="phone" className="a-input" required inputMode="tel" dir="ltr" placeholder="0555 12 34 56" autoComplete="off" />
        </label>
        <label className="a-field">
          <span>Wilaya</span>
          <select name="wilaya" className="a-input" required value={wilaya} onChange={(e) => setWilaya(e.target.value)}>
            <option value="" disabled>
              Choisir…
            </option>
            {wilayas.map((w) => (
              <option key={w.code} value={w.code}>
                {w.code} - {w.name}
              </option>
            ))}
          </select>
        </label>
        <label className="a-field">
          <span>Commune</span>
          <input name="commune" className="a-input" required maxLength={80} list="manual-communes" autoComplete="off" />
          <datalist id="manual-communes">
            {communes.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
        <label className="a-field">
          <span>Livraison</span>
          <select name="delivery" className="a-input" value={mode} onChange={(e) => setMode(e.target.value)}>
            {modes.map((m) => (
              <option key={m.code} value={m.code}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        <label className="a-field">
          <span>
            {kit.name} ({kit.price})
          </span>
          <input name="quantity" type="number" className="a-input" min={1} max={20} value={qty} onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))} />
        </label>
        {accessories.map((a) => (
          <label key={a.slug} className="a-field">
            <span>
              {a.name} ({a.price})
            </span>
            <input type="hidden" name="option" value={a.slug} />
            <input name={`opt_${a.slug}`} type="number" className="a-input" min={0} max={20} value={opts[a.slug] ?? 0} onChange={(e) => setOpts({ ...opts, [a.slug]: Math.max(0, Number(e.target.value) || 0) })} />
          </label>
        ))}
        <label className="a-field">
          <span>Frais de livraison (DA)</span>
          <input name="fee" className="a-input" inputMode="numeric" pattern="\d*" value={fee} onChange={(e) => setFee(e.target.value)} placeholder={grid !== undefined ? `${grid / 100} (grille)` : "à confirmer"} />
        </label>
      </div>
      <label className="a-field">
        <span>Note (facultatif)</span>
        <textarea name="note" className="a-input" rows={2} maxLength={300} />
      </label>
      <label className="a-check">
        <input type="checkbox" name="confirmed" defaultChecked />
        <span>
          <strong>Déjà confirmée avec le client</strong>
          <br />
          <span className="a-muted">Le stock est retiré tout de suite. Décochez pour la mettre « À confirmer ».</span>
        </span>
      </label>
      <p className="a-total" aria-live="polite">
        Total à encaisser : <strong>{da(total)}</strong>
        {feeMinor === null && wilaya && <span className="a-muted"> (frais de livraison à confirmer)</span>}
      </p>
      <div>
        <button type="submit" className="a-btn" disabled={pending}>
          Enregistrer la commande
        </button>
      </div>
    </form>
  );
}
