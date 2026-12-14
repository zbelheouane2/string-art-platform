import { CarrierError, type FetchLike } from "./types";

/** Délai maximal d'un appel à un transporteur. */
export const CARRIER_TIMEOUT_MS = 15_000;

/**
 * Appel JSON à l'API d'un transporteur, avec délai maximal et erreurs lisibles.
 * Le corps des erreurs n'est jamais journalisé (il peut reprendre les données du client).
 */
export async function carrierRequest(fetchImpl: FetchLike, carrier: string, url: string, method: string, headers: Record<string, string>, body?: unknown): Promise<unknown> {
  let res;
  try {
    res = await fetchImpl(url, {
      method,
      headers: { Accept: "application/json", ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(CARRIER_TIMEOUT_MS),
    });
  } catch {
    throw new CarrierError(`${carrier} ne répond pas (réseau ou délai dépassé). Réessayez dans quelques minutes.`);
  }
  if (res.status === 401 || res.status === 403) throw new CarrierError(`${carrier} refuse les identifiants : vérifiez-les dans Livraison.`, res.status);
  if (res.status === 429) throw new CarrierError(`${carrier} limite le nombre d'appels : réessayez dans une minute.`, 429);
  if (!res.ok) {
    let detail = "";
    try {
      const j = (await res.json()) as { message?: unknown; error?: unknown };
      const m = typeof j.message === "string" ? j.message : typeof j.error === "string" ? j.error : "";
      detail = m ? ` : ${m.slice(0, 160)}` : "";
    } catch {
      /* corps illisible */
    }
    throw new CarrierError(`${carrier} a répondu ${res.status}${detail}.`, res.status);
  }
  try {
    return await res.json();
  } catch {
    throw new CarrierError(`${carrier} a renvoyé une réponse illisible.`);
  }
}

/** Sépare « Prénom Nom… » en prénom et nom de famille (les transporteurs demandent les deux). */
export function splitName(fullName: string): { first: string; last: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: "", last: "" };
  if (parts.length === 1) return { first: parts[0], last: parts[0] };
  return { first: parts[0], last: parts.slice(1).join(" ") };
}

/** Téléphone algérien au format local (0XXXXXXXXX) attendu par les transporteurs. */
export function localPhone(phone: string): string {
  const d = phone.replace(/[^\d]/g, "");
  if (d.startsWith("213") && d.length === 12) return "0" + d.slice(3);
  return d;
}

/** Montant en dinars entiers à partir de l'unité mineure. */
export const dinars = (minor: number) => Math.round(minor / 100);
