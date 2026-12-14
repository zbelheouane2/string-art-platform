import { afterEach, describe, expect, it, vi } from "vitest";

const settings = {
  telegramEnabled: true,
  telegramToken: "123456789:AAHabcdefghijklmnopqrstuvwxyz012345",
  telegramChatId: "-100123456",
  pushPublicKey: "pub",
  pushPrivateKey: "priv",
  events: { newOrder: true, alerts: false },
  lastTelegramTestOk: null,
};
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ db: () => ({ pushSubscription: { findMany: async () => [] } }) }));
vi.mock("@/lib/settings", () => ({ getSetting: async () => settings, saveSetting: async () => undefined }));

import { notifyAdmins, sendTelegram, telegramText } from "@/lib/notify/adminAlerts";

afterEach(() => vi.unstubAllGlobals());

describe("notifications de l'équipe", () => {
  it("texte Telegram : titre, détail et lien vers l'admin", () => {
    expect(telegramText({ title: "Nouvelle commande DK-ABC123", body: "5 900 DA · 16 Alger", path: "/admin/commandes/DK-ABC123" }, "https://deekra.dz")).toBe(
      "Nouvelle commande DK-ABC123\n5 900 DA · 16 Alger\nhttps://deekra.dz/admin/commandes/DK-ABC123",
    );
  });

  it("envoie au bot du propriétaire, dans la bonne discussion", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await notifyAdmins({ title: "Nouvelle commande DK-ABC123", body: "5 900 DA", path: "/admin/commandes/DK-ABC123" }, "newOrder");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`https://api.telegram.org/bot${settings.telegramToken}/sendMessage`);
    expect(JSON.parse(String(init.body))).toMatchObject({ chat_id: "-100123456", text: expect.stringContaining("DK-ABC123") });
  });

  it("événement désactivé : rien n'est envoyé", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await notifyAdmins({ title: "Stock bas", body: "", path: "/admin/stock" }, "alerts");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("jeton ou identifiant invalide : aucun appel ; Telegram en panne : pas d'erreur", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("réseau");
    });
    vi.stubGlobal("fetch", fetchMock);
    expect(await sendTelegram({ telegramToken: "x", telegramChatId: "1" }, "t")).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await sendTelegram(settings, "t")).toBe(false);
  });
});
