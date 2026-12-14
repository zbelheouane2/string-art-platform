"use client";

import { useEffect } from "react";

/** Enregistre le service worker de l'admin (installation sur l'écran d'accueil, notifications). */
export function AdminServiceWorker() {
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/admin/sw.js", { scope: "/admin" }).catch(() => undefined);
  }, []);
  return null;
}
