/**
 * Score de risque d'une commande payée à la livraison : aide à décider quelles
 * commandes confirmer d'abord. Calcul pur (sans base de données), à partir de
 * l'historique du numéro et de signaux simples sur la saisie. Le score ne
 * bloque jamais une commande : il est seulement affiché dans l'admin.
 */

export type RiskLevel = "low" | "medium" | "high";

export interface PhoneHistory {
  /** Autres commandes du même numéro, par état (la commande examinée exclue). */
  delivered: number;
  returned: number;
  cancelled: number;
  /** Autres commandes du même numéro encore ouvertes (à confirmer, confirmée, expédiée) passées dans les 3 jours. */
  openRecent: number;
}

export interface RiskInput {
  /** Nom saisi par le client (destinataire, ou acheteur pour un cadeau). */
  name: string;
  phone: string;
  history: PhoneHistory;
  /** Numéro sur la liste noire de l'admin. */
  blocked: boolean;
  /** Nombre de kits commandés. */
  kits: number;
}

export interface Risk {
  level: RiskLevel;
  score: number;
  /** Raisons lisibles, les plus lourdes d'abord. Les signaux positifs commencent par « + ». */
  reasons: string[];
}

/** Seuils : à partir de 50 rouge, à partir de 20 orange. */
export const RISK_HIGH = 50;
export const RISK_MEDIUM = 20;

export const RISK_FR: Record<RiskLevel, string> = { low: "Risque faible", medium: "Risque moyen", high: "Risque élevé" };

/** Nom qui ne ressemble pas à un vrai nom : chiffres, trop court, lettre répétée, un seul mot. */
export function nameProblem(raw: string): string | null {
  const name = raw.trim().replace(/\s+/g, " ");
  if (/\d/.test(name)) return "Nom avec des chiffres";
  const letters = name.replace(/[^\p{L}]/gu, "");
  if (letters.length < 3) return "Nom trop court";
  if (/(\p{L})\1\1/iu.test(name)) return "Nom avec une lettre répétée";
  if (/^(test|azerty|qwerty|aaa|xxx|abc|asdf)/i.test(letters)) return "Nom de test";
  if (!name.includes(" ")) return "Prénom ou nom seul";
  return null;
}

/** Numéro peu crédible : même chiffre répété ou suite de chiffres. */
export function phoneProblem(phone: string): boolean {
  const d = phone.replace(/\D/g, "").replace(/^213/, "0");
  const body = d.slice(-8);
  if (/(\d)\1{5}/.test(body)) return true;
  return body === "12345678" || body === "23456789" || body === "87654321" || body === "98765432";
}

export function assessRisk(input: RiskInput): Risk {
  const items: { points: number; reason: string }[] = [];
  const add = (points: number, reason: string) => items.push({ points, reason });
  const h = input.history;
  if (input.blocked) add(100, "Numéro sur la liste noire");
  if (h.returned > 0) add(40 * Math.min(h.returned, 3), h.returned === 1 ? "1 colis déjà retourné" : `${h.returned} colis déjà retournés`);
  if (h.cancelled > 0) add(15 * Math.min(h.cancelled, 3), h.cancelled === 1 ? "1 commande déjà annulée" : `${h.cancelled} commandes déjà annulées`);
  if (h.openRecent > 0) add(25, h.openRecent === 1 ? "Une autre commande en cours avec ce numéro" : `${h.openRecent} autres commandes en cours avec ce numéro`);
  const np = nameProblem(input.name);
  if (np) add(np === "Prénom ou nom seul" ? 10 : 25, np);
  if (phoneProblem(input.phone)) add(30, "Numéro peu crédible");
  if (input.kits >= 3) add(15, `${input.kits} kits dans la même commande`);
  if (h.delivered > 0) add(-25 * Math.min(h.delivered, 2), h.delivered === 1 ? "+ 1 commande déjà livrée" : `+ ${h.delivered} commandes déjà livrées`);
  const score = Math.max(0, items.reduce((s, i) => s + i.points, 0));
  const level: RiskLevel = input.blocked || score >= RISK_HIGH ? "high" : score >= RISK_MEDIUM ? "medium" : "low";
  const reasons = [...items].sort((a, b) => b.points - a.points).map((i) => i.reason);
  return { level, score, reasons };
}
