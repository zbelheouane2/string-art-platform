import { z } from "zod";

/**
 * Assistant de l'admin (Claude, API Messages avec boucle d'outils gérée ici).
 * Choix : l'API Messages plutôt que Managed Agents, car les outils lisent notre
 * base dans notre serveur et l'échange tient en quelques allers-retours ; pas
 * besoin de conteneur hébergé ni de session longue.
 * Les outils sont en lecture seule et ne renvoient que des chiffres agrégés :
 * aucun nom, téléphone ni adresse de client n'est envoyé à l'API.
 */
export const ASSISTANT_MODEL = "claude-opus-5-5";
export const ASSISTANT_BETAS = ["server-side-fallback-2026-07-01"] as const;
export const MAX_TOOL_ROUNDS = 6;
export const MAX_TOKENS = 8000;

const days = z.number().int().min(1).max(365);

/** Schémas des entrées des outils (vérifiées avant exécution). */
export const TOOL_INPUTS = {
  sales_summary: z.object({ days }).strict(),
  daily_sales: z.object({ days: z.number().int().min(1).max(90) }).strict(),
  stock_levels: z.object({}).strict(),
  orders_by_wilaya: z.object({ days }).strict(),
  promo_codes: z.object({}).strict(),
} as const;
export type ToolName = keyof typeof TOOL_INPUTS;

const daysProp = (max: number) => ({ type: "integer", minimum: 1, maximum: max, description: "Période en jours, jusqu'à aujourd'hui." });

/** Définitions envoyées à l'API (descriptions en français, comme les données). */
export const TOOL_DEFS = [
  {
    name: "sales_summary",
    description: "Résumé des commandes sur une période : nombre par état (à confirmer, confirmée, expédiée, livrée, annulée, retournée), chiffre d'affaires (commandes non annulées), panier moyen, part des commandes par origine (site, téléphone, Instagram…), taux de livraison et de retour.",
    input_schema: { type: "object", properties: { days: daysProp(365) }, required: ["days"], additionalProperties: false },
  },
  {
    name: "daily_sales",
    description: "Nombre de commandes et chiffre d'affaires par jour sur une période (au plus 90 jours).",
    input_schema: { type: "object", properties: { days: daysProp(90) }, required: ["days"], additionalProperties: false },
  },
  {
    name: "stock_levels",
    description: "Stock actuel de chaque article (quantité, rupture, actif) et quantités vendues sur 30 jours.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "orders_by_wilaya",
    description: "Par wilaya sur une période : nombre de commandes, livrées, retournées, annulées, chiffre d'affaires.",
    input_schema: { type: "object", properties: { days: daysProp(365) }, required: ["days"], additionalProperties: false },
  },
  {
    name: "promo_codes",
    description: "Codes promo : type, valeur, actif, dates, utilisations et plafond.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
] as const;

export function systemPrompt(brandName: string, today: string, currency: string): string {
  return [
    `Tu es l'assistant de l'espace admin de ${brandName}, boutique en ligne algérienne de kits de portraits en fils (string art). Tu réponds au propriétaire, en français simple, sauf s'il écrit dans une autre langue.`,
    `Date du jour : ${today}. Les montants des outils sont en unité mineure (centimes) de ${currency} : divise par 100 et écris-les en DA, sans centimes s'ils sont ronds.`,
    "Appuie chaque chiffre sur les outils ; si une donnée manque, dis-le au lieu de l'inventer. Donne d'abord la réponse, puis au plus trois pistes concrètes si elles sont utiles. Réponses courtes, listes plutôt que tableaux larges.",
    "Tu ne peux rien modifier : tu lis seulement des chiffres agrégés, sans données personnelles des clients.",
  ].join("\n");
}

/** Conversation affichée : questions et réponses en texte seulement. */
export const historySchema = z
  .array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().min(1).max(6000) }))
  .max(12);
export type AssistantTurn = z.infer<typeof historySchema>[number];

/** Messages envoyés à l'API : les tours précédents en texte, puis la nouvelle question. */
export function buildMessages(history: AssistantTurn[], question: string) {
  const msgs = history.map((t) => ({ role: t.role, content: t.text }));
  // L'API attend une alternance qui commence par l'utilisateur.
  while (msgs.length && msgs[0].role !== "user") msgs.shift();
  return [...msgs, { role: "user" as const, content: question }];
}

/** Vérifie l'entrée d'un outil demandée par le modèle. */
export function parseToolInput(name: string, input: unknown): { ok: true; name: ToolName; input: Record<string, unknown> } | { ok: false; error: string } {
  if (!(name in TOOL_INPUTS)) return { ok: false, error: `Outil inconnu : ${name}` };
  const p = TOOL_INPUTS[name as ToolName].safeParse(input);
  return p.success ? { ok: true, name: name as ToolName, input: p.data as Record<string, unknown> } : { ok: false, error: `Entrée invalide : ${p.error.issues.map((i) => i.message).join(", ")}` };
}

/** Client minimal (injectable pour les tests). */
export interface AssistantClient {
  create(params: Record<string, unknown>): Promise<{ stop_reason: string | null; content: { type: string; [k: string]: unknown }[] }>;
}

export type AssistantResult = { ok: true; text: string; toolCalls: number } | { ok: false; error: string };

/**
 * Boucle d'outils : le modèle demande des outils, on les exécute (lecture seule),
 * on renvoie les résultats, jusqu'à la réponse finale ou la limite de tours.
 */
export async function runAssistant(opts: { client: AssistantClient; system: string; messages: { role: "user" | "assistant"; content: unknown }[]; effort: "low" | "medium" | "high"; runTool: (name: ToolName, input: Record<string, unknown>) => Promise<unknown> }): Promise<AssistantResult> {
  const messages = [...opts.messages];
  let toolCalls = 0;
  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    const res = await opts.client.create({
      model: ASSISTANT_MODEL,
      max_tokens: MAX_TOKENS,
      betas: [...ASSISTANT_BETAS],
      fallbacks: "default",
      thinking: { type: "adaptive" },
      output_config: { effort: opts.effort },
      system: opts.system,
      tools: TOOL_DEFS,
      tool_choice: { type: "auto" },
      messages,
    });
    const text = res.content
      .filter((b) => b.type === "text")
      .map((b) => String(b.text ?? ""))
      .join("")
      .trim();
    if (res.stop_reason === "refusal") return { ok: false, error: "L'assistant a refusé de répondre à cette question." };
    if (res.stop_reason !== "tool_use") {
      if (!text) return { ok: false, error: "L'assistant n'a pas donné de réponse. Reformulez la question." };
      return { ok: true, text: res.stop_reason === "max_tokens" ? `${text}\n\n(réponse coupée : trop longue)` : text, toolCalls };
    }
    if (round === MAX_TOOL_ROUNDS) break;
    // Le tour de l'assistant est renvoyé tel quel (blocs de réflexion compris).
    messages.push({ role: "assistant", content: res.content });
    const results = [];
    for (const b of res.content.filter((x) => x.type === "tool_use")) {
      toolCalls++;
      const parsed = parseToolInput(String(b.name), b.input);
      let content: string;
      let isError = false;
      if (!parsed.ok) {
        content = parsed.error;
        isError = true;
      } else {
        try {
          content = JSON.stringify(await opts.runTool(parsed.name, parsed.input));
        } catch {
          content = "Erreur pendant la lecture des données.";
          isError = true;
        }
      }
      results.push({ type: "tool_result", tool_use_id: String(b.id), content, ...(isError ? { is_error: true } : {}) });
    }
    messages.push({ role: "user", content: results });
  }
  return { ok: false, error: "Question trop complexe (trop d'étapes). Posez-la en plus petites parties." };
}
