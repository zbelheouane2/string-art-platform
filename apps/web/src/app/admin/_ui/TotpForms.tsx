"use client";

import { useActionState } from "react";
import { confirmTotpAction, newRecoveryCodesAction, type TotpConfirmState } from "../_actions/security";

const INITIAL: TotpConfirmState = { error: null, codes: null };

function Codes({ codes }: { codes: string[] }) {
  return (
    <div className="a-card a-stack a-codes" role="status">
      <h3>Codes de secours : notez-les maintenant</h3>
      <p>Chacun permet de se connecter une seule fois si vous perdez votre téléphone. Ils ne seront plus affichés.</p>
      <ul>
        {codes.map((c) => (
          <li key={c}>
            <code>{c}</code>
          </li>
        ))}
      </ul>
      <p>
        <a href="/admin/securite" className="a-btn a-btn-sm">
          C&apos;est noté
        </a>
      </p>
    </div>
  );
}

function CodeField({ id }: { id: string }) {
  return (
    <label className="a-field" htmlFor={id}>
      <span>Code à 6 chiffres de l&apos;application</span>
      <input id={id} name="code" className="a-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="\d{6}" required />
    </label>
  );
}

export function ConfirmTotpForm() {
  const [state, action, pending] = useActionState(confirmTotpAction, INITIAL);
  if (state.codes) return <Codes codes={state.codes} />;
  return (
    <form action={action} className="a-stack">
      <CodeField id="totp-confirm" />
      {state.error && (
        <p className="a-flash a-flash-error" role="alert">
          {state.error}
        </p>
      )}
      <div>
        <button type="submit" className="a-btn" disabled={pending}>
          Activer la double vérification
        </button>
      </div>
    </form>
  );
}

export function RecoveryCodesForm() {
  const [state, action, pending] = useActionState(newRecoveryCodesAction, INITIAL);
  if (state.codes) return <Codes codes={state.codes} />;
  return (
    <form action={action} className="a-stack">
      <CodeField id="totp-recovery" />
      {state.error && (
        <p className="a-flash a-flash-error" role="alert">
          {state.error}
        </p>
      )}
      <div>
        <button type="submit" className="a-btn a-btn-ghost" disabled={pending}>
          Créer de nouveaux codes de secours
        </button>
      </div>
    </form>
  );
}
