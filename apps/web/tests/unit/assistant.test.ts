import { describe, expect, it } from "vitest";
import { ASSISTANT_MODEL, buildMessages, historySchema, MAX_TOOL_ROUNDS, parseToolInput, runAssistant, TOOL_DEFS, TOOL_INPUTS, type AssistantClient } from "@/lib/admin/assistantCore";
import { assistantSchema } from "@/lib/settingsSchemas";

type Res = Awaited<ReturnType<AssistantClient["create"]>>;
function scripted(replies: Res[]) {
  const calls: Record<string, unknown>[] = [];
  const client: AssistantClient = {
    create: async (p) => {
      calls.push(structuredClone(p));
      const r = replies.shift();
      if (!r) throw new Error("plus de réponse");
      return r;
    },
  };
  return { client, calls };
}

const toolUse = (id: string, name: string, input: unknown): Res => ({ stop_reason: "tool_use", content: [{ type: "thinking", thinking: "", signature: "sig" }, { type: "tool_use", id, name, input }] });
const final = (text: string, stop = "end_turn"): Res => ({ stop_reason: stop, content: [{ type: "text", text }] });

describe("assistant : réglages et entrées", () => {
  it("chaque outil défini a un schéma de vérification", () => {
    expect(TOOL_DEFS.map((t) => t.name).sort()).toEqual(Object.keys(TOOL_INPUTS).sort());
  });
  it("vérifie les entrées des outils", () => {
    expect(parseToolInput("sales_summary", { days: 7 })).toMatchObject({ ok: true });
    expect(parseToolInput("sales_summary", { days: 0 })).toMatchObject({ ok: false });
    expect(parseToolInput("daily_sales", { days: 200 })).toMatchObject({ ok: false });
    expect(parseToolInput("stock_levels", { extra: 1 })).toMatchObject({ ok: false });
    expect(parseToolInput("drop_table", {})).toMatchObject({ ok: false });
  });
  it("historique en texte, commençant par une question", () => {
    expect(buildMessages([{ role: "assistant", text: "Bonjour" }, { role: "user", text: "Q1" }, { role: "assistant", text: "R1" }], "Q2")).toEqual([
      { role: "user", content: "Q1" },
      { role: "assistant", content: "R1" },
      { role: "user", content: "Q2" },
    ]);
    expect(historySchema.safeParse(Array.from({ length: 13 }, () => ({ role: "user", text: "x" }))).success).toBe(false);
  });
  it("schéma du réglage", () => {
    expect(assistantSchema.safeParse({ enabled: true, apiKey: "sk-ant-x", effort: "medium" }).success).toBe(true);
    expect(assistantSchema.safeParse({ enabled: true, apiKey: "", effort: "max" }).success).toBe(false);
  });
});

describe("assistant : boucle d'outils", () => {
  it("exécute l'outil, renvoie le résultat puis donne la réponse", async () => {
    const { client, calls } = scripted([toolUse("t1", "sales_summary", { days: 7 }), final("12 commandes cette semaine.")]);
    const ran: unknown[] = [];
    const r = await runAssistant({ client, system: "s", messages: [{ role: "user", content: "Ventes ?" }], effort: "medium", runTool: async (n, i) => (ran.push([n, i]), { orders: 12 }) });
    expect(r).toEqual({ ok: true, text: "12 commandes cette semaine.", toolCalls: 1 });
    expect(ran).toEqual([["sales_summary", { days: 7 }]]);
    // Requête : modèle, réflexion adaptative, effort, repli serveur, choix d'outil automatique.
    expect(calls[0]).toMatchObject({ model: ASSISTANT_MODEL, thinking: { type: "adaptive" }, output_config: { effort: "medium" }, fallbacks: "default", betas: ["server-side-fallback-2026-07-01"], tool_choice: { type: "auto" } });
    expect(calls[0]).not.toHaveProperty("temperature");
    // Deuxième requête : tour de l'assistant renvoyé tel quel, puis le résultat de l'outil.
    const msgs = calls[1].messages as { role: string; content: { type: string; tool_use_id?: string; content?: string }[] }[];
    expect(msgs[1].content[0].type).toBe("thinking");
    expect(msgs[2].content[0]).toMatchObject({ type: "tool_result", tool_use_id: "t1", content: JSON.stringify({ orders: 12 }) });
  });
  it("entrée invalide : erreur renvoyée au modèle, sans exécution", async () => {
    const { client, calls } = scripted([toolUse("t1", "daily_sales", { days: 999 }), final("Je limite à 90 jours.")]);
    let ran = 0;
    const r = await runAssistant({ client, system: "s", messages: [{ role: "user", content: "?" }], effort: "low", runTool: async () => (ran++, {}) });
    expect(r.ok).toBe(true);
    expect(ran).toBe(0);
    const res = (calls[1].messages as { content: { is_error?: boolean }[] }[])[2].content[0];
    expect(res.is_error).toBe(true);
  });
  it("refus et réponse coupée", async () => {
    expect(await runAssistant({ client: scripted([{ stop_reason: "refusal", content: [] }]).client, system: "s", messages: [], effort: "low", runTool: async () => ({}) })).toMatchObject({ ok: false });
    const cut = await runAssistant({ client: scripted([final("Début", "max_tokens")]).client, system: "s", messages: [], effort: "low", runTool: async () => ({}) });
    expect(cut.ok && cut.text).toMatch(/coupée/);
  });
  it("s'arrête après le nombre maximal de tours", async () => {
    const replies = Array.from({ length: MAX_TOOL_ROUNDS + 1 }, (_, i) => toolUse(`t${i}`, "stock_levels", {}));
    const { client, calls } = scripted(replies);
    const r = await runAssistant({ client, system: "s", messages: [{ role: "user", content: "?" }], effort: "low", runTool: async () => ({}) });
    expect(r).toMatchObject({ ok: false });
    expect(calls).toHaveLength(MAX_TOOL_ROUNDS + 1);
  });
});
