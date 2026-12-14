"use client";

import { useActionState, useEffect, useRef } from "react";
import { askAssistantAction, type AskState } from "../_actions/assistant";

const EXAMPLES = ["Comment se sont passées les ventes des 7 derniers jours ?", "Quelles wilayas ont le plus de retours ce mois-ci ?", "Quels articles risquent d'être en rupture bientôt ?"];

/** Conversation avec l'assistant : la question part au serveur, la réponse s'ajoute à la liste. */
export function AssistantChat() {
  const [state, action, pending] = useActionState<AskState, FormData>(askAssistantAction, { history: [], error: null });
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!state.error && input.current) input.current.value = "";
  }, [state]);
  return (
    <div className="a-stack">
      {state.history.length === 0 ? (
        <div className="a-inline a-wrap">
          {EXAMPLES.map((q) => (
            <button
              key={q}
              type="button"
              className="a-btn a-btn-sm a-btn-ghost"
              onClick={() => {
                if (input.current) input.current.value = q;
                input.current?.focus();
              }}
            >
              {q}
            </button>
          ))}
        </div>
      ) : (
        <ol className="a-chat" aria-label="Conversation" aria-live="polite">
          {state.history.map((t, i) => (
            <li key={i} className={t.role === "user" ? "a-chat-q" : "a-chat-a"}>
              <span className="visually-hidden">{t.role === "user" ? "Vous :" : "Assistant :"}</span>
              {t.text}
            </li>
          ))}
        </ol>
      )}
      {state.error && (
        <p className="a-flash a-flash-error" role="alert">
          {state.error}
        </p>
      )}
      <form ref={form} action={action} className="a-stack">
        <label htmlFor="assistant-q">Votre question</label>
        <textarea
          ref={input}
          id="assistant-q"
          name="question"
          className="a-input"
          rows={3}
          maxLength={2000}
          required
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) form.current?.requestSubmit();
          }}
        />
        <button type="submit" className="a-btn" disabled={pending}>
          {pending ? "L'assistant réfléchit…" : "Demander"}
        </button>
      </form>
    </div>
  );
}
