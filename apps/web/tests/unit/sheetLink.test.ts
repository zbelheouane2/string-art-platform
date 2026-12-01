import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ db: () => ({}) }));
vi.mock("@/lib/settings", () => ({ getSetting: async () => ({}) }));

import { postToSheet } from "@/lib/notify/orderSheet";
import { diagnoseSheetPage, sheetTestError } from "@/lib/notify/sheetDiagnosis";
import { checkSheetUrl, sheetScript, SHEET_SCRIPT_VERSION } from "@/lib/notify/sheetScript";

const EXEC = "https://script.google.com/macros/s/AKfycbzAbCdEfGhIjKlMnOpQrStUvWxYz0123456789/exec";
const ECHO = "https://script.googleusercontent.com/macros/echo?user_content_key=abc&lib=xyz";

/** Exécute le script Apps Script généré dans un faux environnement Google. */
function runScript(secret: string, opts: { bound?: boolean } = {}) {
  const rows: unknown[][] = [];
  const sheet = {
    getName: () => "Feuille 1",
    getLastRow: () => rows.length,
    appendRow: (r: unknown[]) => rows.push(r),
    getRange: (row: number, col: number, nRows?: number) => ({
      getValues: () => rows.slice(row - 1, row - 1 + (nRows ?? 1)).map((r) => [r[col - 1]]),
      setValue: (v: unknown) => {
        rows[row - 1][col - 1] = v;
      },
    }),
  };
  const env = {
    SpreadsheetApp: { getActiveSpreadsheet: () => (opts.bound === false ? null : { getSheets: () => [sheet] }) },
    LockService: { getScriptLock: () => ({ waitLock: () => undefined, releaseLock: () => undefined }) },
    ContentService: { MimeType: { JSON: "json" }, createTextOutput: (t: string) => ({ setMimeType: () => JSON.parse(t) }) },
  };
  const api = new Function(...Object.keys(env), `${sheetScript(secret)}; return { doGet, doPost };`)(...Object.values(env)) as {
    doGet: () => Record<string, unknown>;
    doPost: (e: unknown) => Record<string, unknown>;
  };
  const post = (body: unknown) => api.doPost({ postData: { contents: JSON.stringify(body) } });
  return { ...api, post, rows };
}

describe("script Google (version 4)", () => {
  const S = "secret-de-test-123456";

  it("répond à une simple visite (doGet) sans rien révéler", () => {
    const r = runScript(S).doGet();
    expect(r).toMatchObject({ ok: true, deekra: true, version: SHEET_SCRIPT_VERSION });
    expect(JSON.stringify(r)).not.toContain(S);
  });

  it("test, commande et statut avec le bon secret ; refus sinon", () => {
    const s = runScript(S);
    expect(s.post({ secret: "faux", type: "test" })).toMatchObject({ ok: false, error: "secret" });
    expect(s.post({ secret: S, type: "test" })).toMatchObject({ ok: true, version: 4, sheet: "Feuille 1" });
    expect(s.rows).toHaveLength(0);
    expect(s.post({ secret: S, type: "order", order: { number: "DK-1", phone: "0555123456", fullName: "=1+1" } })).toMatchObject({ ok: true });
    expect(s.rows).toHaveLength(2);
    expect(s.rows[1][0]).toBe("DK-1");
    expect(s.rows[1]).toContain("'0555123456");
    expect(s.rows[1]).toContain("'=1+1");
    expect(s.rows[1].at(-1)).toBe("À confirmer");
    expect(s.post({ secret: S, type: "status", number: "DK-1", status: "Confirmée" })).toMatchObject({ ok: true });
    expect(s.rows[1].at(-1)).toBe("Confirmée");
    expect(s.post({ secret: S, type: "status", number: "DK-9", status: "Livrée" })).toMatchObject({ ok: false, error: "introuvable" });
  });

  it("répond en JSON même sur un message vide, un script non rattaché ou une erreur", () => {
    expect(runScript(S).doPost(undefined)).toMatchObject({ ok: false, error: "secret" });
    expect(runScript(S).doPost({ postData: { contents: "pas du json" } })).toMatchObject({ ok: false, error: "format" });
    expect(runScript(S, { bound: false }).post({ secret: S, type: "test" })).toMatchObject({ ok: false, error: "feuille" });
    const s = runScript(S);
    s.rows.push(["Commande"]);
    (s.rows as unknown as { push: unknown }).push = () => {
      throw new Error("quota");
    };
    expect(s.post({ secret: S, type: "order", order: {} })).toMatchObject({ ok: false, error: "script", message: "quota" });
  });
});

describe("adresse collée dans l'admin", () => {
  it("accepte /exec (même avec espaces, paramètres ou domaine Workspace)", () => {
    expect(checkSheetUrl(`  ${EXEC}?x=1 `)).toEqual({ url: EXEC });
    expect(checkSheetUrl(`${EXEC}/`)).toEqual({ url: EXEC });
    expect("url" in checkSheetUrl("https://script.google.com/a/macros/deekra.com/s/AKfycbz0123456789abcdef/exec")).toBe(true);
    expect(checkSheetUrl("")).toEqual({ url: "" });
  });

  it("explique les adresses courantes mais fausses", () => {
    expect(checkSheetUrl(EXEC.replace("/exec", "/dev"))).toMatchObject({ error: expect.stringContaining("/dev") });
    expect(checkSheetUrl("https://docs.google.com/spreadsheets/d/abc/edit")).toMatchObject({ error: expect.stringContaining("feuille") });
    expect(checkSheetUrl("https://script.google.com/home/projects/abc/edit")).toMatchObject({ error: expect.stringContaining("éditeur") });
    expect(checkSheetUrl(ECHO)).toHaveProperty("error");
    expect(checkSheetUrl("https://evil.example/exec")).toHaveProperty("error");
  });
});

describe("diagnostic des pages Google", () => {
  it("reconnaît connexion, autorisation, erreur de script et adresse inconnue", () => {
    expect(diagnoseSheetPage(200, "https://accounts.google.com/v3/signin/identifier?continue=x", "<html>…</html>").problem).toBe("login");
    expect(diagnoseSheetPage(200, ECHO, "<div>Authorization is required to perform that action.</div>").problem).toBe("authorization");
    expect(diagnoseSheetPage(200, ECHO, "<div>TypeError: Cannot read properties of null (reading 'getSheets')</div>")).toMatchObject({
      problem: "script-error",
      detail: expect.stringContaining("getSheets"),
    });
    expect(diagnoseSheetPage(200, EXEC, "<div>Script function not found: doPost</div>").problem).toBe("script-error");
    expect(diagnoseSheetPage(404, EXEC, "<p>Sorry, unable to open the file at this time.</p>").problem).toBe("not-found");
    expect(diagnoseSheetPage(500, EXEC, "<p>?</p>")).toEqual({ problem: "not-json", detail: "HTTP 500" });
  });

  it("donne un message différent pour chaque cause", () => {
    const msgs = [
      { ok: false, error: "secret" },
      { ok: false, error: "feuille" },
      { ok: false, error: "script", message: "quota" },
      { ok: false, problem: "login" as const },
      { ok: false, problem: "authorization" as const },
      { ok: false, problem: "not-found" as const },
      { ok: false, problem: "network" as const },
      { ok: false, problem: "not-json" as const },
    ].map(sheetTestError);
    expect(new Set(msgs).size).toBe(msgs.length);
    expect(msgs[3]).toContain("Tout le monde");
  });
});

describe("envoi au script (redirection Google)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("suit la redirection 302 en GET et lit la réponse JSON", async () => {
    const calls: { url: string; method: string }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ url, method: init.method ?? "GET" });
      if (url === EXEC) return new Response(null, { status: 302, headers: { location: ECHO } });
      return new Response(JSON.stringify({ ok: true, version: 4, sheet: "Feuille 1" }), { status: 200 });
    });
    const r = await postToSheet({ url: EXEC, secret: "s" }, { type: "test" });
    expect(r).toMatchObject({ ok: true, sheet: "Feuille 1" });
    expect(calls).toEqual([
      { url: EXEC, method: "POST" },
      { url: ECHO, method: "GET" },
    ]);
  });

  it("signale une page de connexion Google (accès pas « Tout le monde »)", async () => {
    vi.stubGlobal("fetch", async (url: string) =>
      url === EXEC
        ? new Response(null, { status: 302, headers: { location: "https://accounts.google.com/ServiceLogin?continue=x" } })
        : new Response("<html>Connexion</html>", { status: 200 }),
    );
    expect(await postToSheet({ url: EXEC, secret: "s" }, { type: "test" })).toMatchObject({ ok: false, problem: "login" });
  });

  it("signale une coupure réseau", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new Error("ECONNRESET");
    });
    expect(await postToSheet({ url: EXEC, secret: "s" }, { type: "test" })).toEqual({ ok: false, problem: "network" });
  });
});
