"use client";

import { useEffect, useState } from "react";
import { savePushSubscriptionAction, removePushSubscriptionAction } from "../_actions/notifications";

type State = "loading" | "unsupported" | "ios-install" | "denied" | "off" | "on" | "busy";

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration() {
  return (await navigator.serviceWorker.getRegistration("/admin")) ?? navigator.serviceWorker.register("/admin/sw.js", { scope: "/admin" });
}

/** Active ou coupe les notifications de commandes sur cet appareil. */
export function PushToggle({ publicKey }: { publicKey: string }) {
  const [state, setState] = useState<State>("loading");
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
      const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return setState(ios && !standalone ? "ios-install" : "unsupported");
      if (Notification.permission === "denied") return setState("denied");
      const sub = await (await registration()).pushManager.getSubscription();
      setState(sub ? "on" : "off");
    })().catch(() => setState("unsupported"));
  }, []);

  async function enable() {
    setError("");
    setState("busy");
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setState(perm === "denied" ? "denied" : "off");
      const reg = await registration();
      await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) });
      const json = sub.toJSON();
      const res = await savePushSubscriptionAction({ endpoint: json.endpoint ?? "", p256dh: json.keys?.p256dh ?? "", auth: json.keys?.auth ?? "", label: navigator.userAgent.slice(0, 120) });
      if (!res.ok) throw new Error(res.error);
      setState("on");
    } catch (e) {
      setError((e as Error).message || "Activation impossible.");
      setState("off");
    }
  }

  async function disable() {
    setState("busy");
    const sub = await (await registration()).pushManager.getSubscription();
    if (sub) {
      await removePushSubscriptionAction(sub.endpoint);
      await sub.unsubscribe();
    }
    setState("off");
  }

  return (
    <div className="a-stack">
      {state === "loading" && <p className="a-muted">Vérification de cet appareil…</p>}
      {state === "unsupported" && <p className="a-muted">Ce navigateur ne permet pas les notifications. Sur Android, utilisez Chrome ; sur iPhone, Safari (iOS 16.4 ou plus récent).</p>}
      {state === "ios-install" && (
        <p>
          Sur iPhone, installez d&apos;abord l&apos;admin : dans Safari, touchez <strong>Partager</strong> puis <strong>Sur l&apos;écran d&apos;accueil</strong>. Ouvrez ensuite « Deekra admin » depuis l&apos;écran d&apos;accueil et revenez sur cette page.
        </p>
      )}
      {state === "denied" && <p>Les notifications sont bloquées pour ce site. Autorisez-les dans les réglages du navigateur (icône de cadenas à côté de l&apos;adresse), puis rechargez la page.</p>}
      {(state === "off" || state === "busy") && (
        <div>
          <button type="button" className="a-btn" onClick={enable} disabled={state === "busy"}>
            Activer les notifications sur cet appareil
          </button>
        </div>
      )}
      {state === "on" && (
        <div className="a-actions">
          <p role="status">
            <strong>Activées sur cet appareil.</strong>
          </p>
          <button type="button" className="a-btn a-btn-ghost" onClick={disable}>
            Couper sur cet appareil
          </button>
        </div>
      )}
      {error && (
        <p className="a-flash a-flash-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
