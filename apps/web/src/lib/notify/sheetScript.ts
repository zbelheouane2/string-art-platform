/**
 * Script Google Apps Script à coller dans la Google Sheet des commandes.
 * Il reçoit trois sortes de messages du site, tous protégés par le mot secret :
 * « order » (nouvelle ligne), « status » (mise à jour de la colonne Statut) et
 * « test » (vérifie la liaison sans rien écrire).
 * Version 3 : tout texte qui commence par = + - @ est écrit comme du texte,
 * jamais comme une formule (un client ne peut pas piéger la feuille).
 * Version 4 : répond toujours en JSON, même en cas d'erreur (le site peut dire
 * précisément ce qui ne va pas), page de vérification ouverte dans un
 * navigateur (doGet), verrou contre deux commandes simultanées, et message
 * clair si le script n'est pas rattaché à la feuille.
 */
export const SHEET_SCRIPT_VERSION = 4;

/** Caractères qui feraient lire une cellule comme une formule par Google Sheets ou Excel. */
const FORMULA_START = /^[=+\-@\t\r]/;

/**
 * Texte saisi par un client → valeur sûre pour une cellule : une apostrophe
 * devant (invisible dans la feuille) empêche toute formule.
 */
export function sheetSafe(value: string): string {
  return FORMULA_START.test(value) ? `'${value}` : value;
}

export const SHEET_COLUMNS = [
  ["number", "Commande"],
  ["createdAt", "Date"],
  ["fullName", "Nom"],
  ["phone", "Téléphone"],
  ["wilaya", "Wilaya"],
  ["commune", "Commune"],
  ["delivery", "Livraison"],
  ["payment", "Paiement"],
  ["quantity", "Quantité"],
  ["options", "Options"],
  ["promo", "Code promo"],
  ["discount", "Remise"],
  ["deliveryFee", "Frais de livraison"],
  ["total", "Total"],
  ["currency", "Devise"],
  ["note", "Remarque"],
  ["locale", "Langue"],
  ["gift", "Cadeau"],
  ["buyerName", "Acheteur"],
  ["buyerPhone", "Tél. acheteur"],
  ["buyerEmail", "E-mail acheteur"],
  ["giftMessage", "Message cadeau"],
] as const;

/** Échappe une chaîne pour l'écrire entre guillemets dans le script. */
const js = (s: string) => JSON.stringify(s);

export function sheetScript(secret: string): string {
  const keys = SHEET_COLUMNS.map(([k]) => js(k)).join(", ");
  const headers = SHEET_COLUMNS.map(([, h]) => js(h)).join(", ");
  return `// DeeKra : réception des commandes (version ${SHEET_SCRIPT_VERSION}).
// À coller depuis la feuille : Extensions → Apps Script.
const SECRET = ${js(secret || "CHANGEZ-MOI")};
const VERSION = ${SHEET_SCRIPT_VERSION};
const COLUMNS = [${keys}];
const HEADERS = [${headers}, "Statut"];
const TEXT_COLUMNS = ["phone", "buyerPhone"];

// Ouvrir l'adresse /exec dans un navigateur affiche ce message : l'accès est bon.
function doGet() {
  return json({ ok: true, deekra: true, version: VERSION, message: "Le script DeeKra fonctionne. Collez cette adresse dans l'admin du site." });
}

function doPost(e) {
  let data;
  try {
    data = JSON.parse((e && e.postData && e.postData.contents) || "{}");
  } catch (err) {
    return json({ ok: false, error: "format", version: VERSION });
  }
  if (data.secret !== SECRET) return json({ ok: false, error: "secret", version: VERSION });
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    const book = SpreadsheetApp.getActiveSpreadsheet();
    if (!book) return json({ ok: false, error: "feuille", version: VERSION });
    const sheet = book.getSheets()[0];
    if (data.type === "test") return json({ ok: true, version: VERSION, sheet: sheet.getName() });
    if (sheet.getLastRow() === 0) sheet.appendRow(HEADERS);
    if (data.type === "status") {
      const numbers = sheet.getRange(1, 1, sheet.getLastRow(), 1).getValues();
      for (let i = numbers.length - 1; i >= 1; i--) {
        if (String(numbers[i][0]) === String(data.number)) {
          sheet.getRange(i + 1, HEADERS.length).setValue(data.status);
          return json({ ok: true, version: VERSION });
        }
      }
      return json({ ok: false, error: "introuvable", version: VERSION });
    }
    const o = data.order || {};
    // Frais vides = à confirmer par téléphone.
    const row = COLUMNS.map((k) => cell(k, o[k]));
    sheet.appendRow(row.concat([data.status || "À confirmer"]));
    return json({ ok: true, version: VERSION });
  } catch (err) {
    return json({ ok: false, error: "script", message: String(err && err.message || err).slice(0, 200), version: VERSION });
  } finally {
    lock.releaseLock();
  }
}

// Téléphones en texte (garde le 0 initial) ; texte commençant par = + - @ jamais lu comme une formule.
function cell(k, v) {
  if (v === null || v === undefined) return "";
  if (typeof v !== "string") return v;
  if (v.charAt(0) === "'") return v;
  if (TEXT_COLUMNS.indexOf(k) >= 0 && v) return "'" + v;
  return /^[=+@\\t\\r-]/.test(v) ? "'" + v : v;
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
`;
}

/** Adresse d'une application Web Apps Script publiée (…/macros/s/<id>/exec, éventuellement /a/macros/<domaine>/s/…). */
export const SHEET_URL_RE = /^https:\/\/script\.google\.com\/(a\/macros\/[a-z0-9.-]+|macros)\/s\/[A-Za-z0-9_-]{10,200}\/exec$/;

/**
 * Nettoie l'adresse collée par le propriétaire (espaces, paramètres, « /dev »)
 * et explique ce qui ne va pas ; renvoie l'adresse propre ou un message d'erreur.
 */
export function checkSheetUrl(raw: string): { url: string } | { error: string } {
  const url = raw.trim().replace(/[?#].*$/, "").replace(/\/+$/, "");
  if (!url) return { url: "" };
  if (/^https:\/\/script\.google\.com\/.+\/dev$/.test(url))
    return { error: "Cette adresse finit par /dev : c'est l'adresse de test, réservée à vous. Prenez celle du déploiement « Application Web », qui finit par /exec." };
  if (/^https:\/\/docs\.google\.com\/spreadsheets\//.test(url))
    return { error: "C'est l'adresse de la feuille, pas celle du script. Dans Apps Script : Déployer → Gérer les déploiements, puis copiez l'adresse « Application Web » (elle finit par /exec)." };
  if (/^https:\/\/script\.google\.com\/(home|d\/)/.test(url))
    return { error: "C'est l'adresse de l'éditeur de script. Il faut celle du déploiement « Application Web » (Déployer → Gérer les déploiements), qui finit par /exec." };
  if (!SHEET_URL_RE.test(url)) return { error: "L'adresse doit commencer par https://script.google.com/macros/s/… et finir par /exec." };
  return { url };
}
