"use server";

import { requireAdmin } from "@/lib/admin/auth";
import { audit, go, str } from "@/lib/admin/actionHelpers";
import { askAssistant, testAssistantKey } from "@/lib/admin/assistant";
import { historySchema, type AssistantTurn } from "@/lib/admin/assistantCore";
import { getSetting, saveSetting } from "@/lib/settings";

const PAGE = "/admin/assistant";
/** Clé API Anthropic : « sk-ant-… », caractères visibles sans espace. */
const KEY_RE = /^sk-ant-[A-Za-z0-9_-]{20,280}$/;

export async function saveAssistantAction(form: FormData): Promise<void> {
  const me = await requireAdmin("settings");
  const cur = await getSetting("assistant");
  const keyInput = str(form, "apiKey", 300);
  const apiKey = keyInput || cur.apiKey;
  const enabled = form.get("enabled") === "on";
  const effort = (["low", "medium", "high"] as const).find((e) => e === form.get("effort")) ?? "medium";
  if (keyInput && !KEY_RE.test(keyInput)) go(PAGE, { erreur: "Clé API invalide : elle commence par sk-ant- (copiez-la en entier depuis la console Anthropic)." });
  if (enabled && !apiKey) go(PAGE, { erreur: "Ajoutez la clé API avant d'activer l'assistant." });
  await saveSetting("assistant", { enabled, apiKey, effort }, me.actor);
  await audit(me.actor, "settings.assistant", "assistant", { enabled, effort, keyChanged: apiKey !== cur.apiKey });
  go(PAGE, { ok: "Réglages de l'assistant enregistrés." });
}

export async function clearAssistantKeyAction(): Promise<void> {
  const me = await requireAdmin("settings");
  const cur = await getSetting("assistant");
  await saveSetting("assistant", { ...cur, enabled: false, apiKey: "" }, me.actor);
  await audit(me.actor, "settings.assistant", "assistant", { cleared: true });
  go(PAGE, { ok: "Clé effacée, assistant désactivé." });
}

export async function testAssistantAction(): Promise<void> {
  await requireAdmin("settings");
  const cur = await getSetting("assistant");
  if (!cur.apiKey) go(PAGE, { erreur: "Ajoutez d'abord la clé API." });
  const r = await testAssistantKey(cur.apiKey);
  go(PAGE, r.ok ? { ok: "Clé API acceptée." } : { erreur: r.error });
}

export type AskState = { history: AssistantTurn[]; error: string | null };

/** Question posée depuis la page Assistant (réservée à l'administrateur : statistiques). */
export async function askAssistantAction(prev: AskState, form: FormData): Promise<AskState> {
  const me = await requireAdmin("stats");
  const question = str(form, "question", 2000);
  const history = historySchema.safeParse(prev.history).success ? prev.history.slice(-10) : [];
  if (question.length < 2) return { history, error: "Écrivez une question." };
  const r = await askAssistant(history, question);
  // Le journal garde la trace de l'usage, pas le contenu de la question.
  await audit(me.actor, "assistant.question", "assistant", { ok: r.ok, toolCalls: r.ok ? r.toolCalls : 0 });
  if (!r.ok) return { history, error: r.error };
  return { history: [...history, { role: "user", text: question }, { role: "assistant", text: r.text.slice(0, 6000) }], error: null };
}
