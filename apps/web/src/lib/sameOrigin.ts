/**
 * Protection CSRF des routes /api appelées par le navigateur (envoi de photo,
 * choix du portrait, avancement du guide). Les actions de formulaire de Next.js
 * comparent déjà l'origine de la requête à l'adresse du site ; les routes /api
 * ne le font pas : un autre site pourrait faire envoyer une requête au
 * navigateur d'un client dont le code est ouvert.
 *
 * Refusé : requête marquée « cross-site » par le navigateur (Sec-Fetch-Site),
 * ou en-tête Origin qui ne correspond pas à l'adresse du site.
 * Accepté : même site, ou absence de ces en-têtes (outil hors navigateur, qui
 * n'a de toute façon pas le cookie du client).
 */
export function isSameOriginRequest(req: Request, env: Record<string, string | undefined> = process.env): boolean {
  const fetchSite = req.headers.get("sec-fetch-site");
  if (fetchSite === "cross-site") return false;
  const origin = req.headers.get("origin");
  if (!origin) return true;
  let originHost: string;
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return false;
  }
  const allowed = new Set<string>();
  for (const h of [req.headers.get("x-forwarded-host"), req.headers.get("host")]) if (h) allowed.add(h.split(",")[0].trim().toLowerCase());
  for (const u of [env.PUBLIC_BASE_URL, env.NEXT_PUBLIC_SITE_URL]) {
    if (!u) continue;
    try {
      const host = new URL(u).host.toLowerCase();
      allowed.add(host);
      allowed.add(host.startsWith("www.") ? host.slice(4) : `www.${host}`);
    } catch {
      /* adresse mal saisie : ignorée */
    }
  }
  return allowed.has(originHost);
}
