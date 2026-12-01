/**
 * Diagnostic de la liaison Google Sheets : quand Google ne renvoie pas la
 * réponse JSON du script, on lit la page reçue pour dire au propriétaire,
 * en français simple, ce qu'il doit corriger (accès, autorisation, adresse…).
 * Module sans dépendance serveur : testable seul.
 */
/** Pourquoi Google n'a pas donné de réponse JSON (pour un message clair dans l'admin). */
export type SheetProblem =
  | "network" // pas de réponse du tout (coupure, délai dépassé)
  | "login" // Google demande de se connecter : accès pas réglé sur « Tout le monde »
  | "not-found" // adresse inconnue ou déploiement supprimé
  | "authorization" // le propriétaire n'a pas encore accepté l'autorisation du script
  | "script-error" // le script a planté (page d'erreur Google)
  | "not-json"; // autre page reçue

export type SheetReply = Record<string, unknown> & { problem?: SheetProblem; detail?: string };

/** Lit une page HTML renvoyée par Google et en déduit le problème. */
export function diagnoseSheetPage(status: number, finalUrl: string, body: string): { problem: SheetProblem; detail?: string } {
  const text = body
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
  if (/^https:\/\/accounts\.google\.com\//.test(finalUrl) || /ServiceLogin/.test(body)) return { problem: "login" };
  if (/authori[sz]ation is required|needs your permission|autorisation (est )?requise|besoin de votre autorisation/i.test(text)) return { problem: "authorization" };
  const err = text.match(/((?:TypeError|ReferenceError|SyntaxError|Exception|Erreur|Error|Script function not found|Fonction de script introuvable)[^.]{0,160})/i);
  if (err) return { problem: "script-error", detail: err[1].slice(0, 160) };
  if (status === 404 || /not found|could not be found|introuvable|n'existe pas/i.test(text)) return { problem: "not-found" };
  return { problem: "not-json", detail: status !== 200 ? `HTTP ${status}` : undefined };
}

/** Message clair, en français simple, pour chaque cause d'échec du test. */
export function sheetTestError(r: SheetReply): string {
  if (r.error === "secret") return "Google a répondu, mais le mot secret ne correspond pas : le script collé dans Google n'est pas celui de l'étape 2. Recopiez-le, enregistrez, puis Déployer → Gérer les déploiements → crayon → Version : Nouvelle version → Déployer.";
  if (r.error === "feuille") return "Le script n'est pas rattaché à une feuille. Ouvrez votre Google Sheet, menu Extensions → Apps Script, et collez le script là (pas depuis script.google.com).";
  if (r.error === "script") return `Le script Google a rencontré une erreur${r.message ? ` (« ${String(r.message).slice(0, 160)} »)` : ""}. Recopiez le script de l'étape 2 et redéployez-le.`;
  if (r.error === "format") return "Le script a reçu un message illisible. Recopiez le script de l'étape 2 et redéployez-le.";
  switch (r.problem) {
    case "login":
      return "Google demande de se connecter : l'accès n'est pas réglé sur « Tout le monde ». Déployer → Gérer les déploiements → crayon → Qui a accès : « Tout le monde » (pas « Tout le monde avec un compte Google ») → Déployer.";
    case "authorization":
      return "Google attend votre autorisation. Dans Apps Script, cliquez sur Exécuter (fonction doGet), acceptez l'autorisation (Paramètres avancés → Accéder au projet), puis refaites le test.";
    case "not-found":
      return "Google ne trouve pas cette adresse. Après un « Nouveau déploiement », l'adresse change : copiez la nouvelle adresse /exec, collez-la dans Réglages, cliquez sur Enregistrer puis sur Tester.";
    case "script-error":
      return `Le script Google a planté${r.detail ? ` (« ${r.detail} »)` : ""}. Vérifiez qu'il a été collé depuis la feuille (Extensions → Apps Script), en entier, puis redéployez une nouvelle version.`;
    case "network":
      return "Google n'a pas répondu à temps. Réessayez dans une minute ; si cela recommence, vérifiez l'adresse.";
    default:
      return `Google a renvoyé une page inattendue${r.detail ? ` (${r.detail})` : ""}. Ouvrez l'adresse /exec dans une fenêtre de navigation privée : vous devez lire « Le script DeeKra fonctionne ». Sinon, refaites l'étape 4.`;
  }
}

