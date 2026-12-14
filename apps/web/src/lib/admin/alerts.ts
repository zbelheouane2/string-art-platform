/**
 * Alertes automatiques de l'admin (calcul pur, testable) : à partir d'un
 * instantané de la boutique, liste ce qui demande une action.
 */
export interface AlertSnapshot {
  /** Articles dont le stock est suivi. */
  stock: { slug: string; name: string; quantity: number; soldOut: boolean }[];
  /** Codes promo actifs avec un plafond d'utilisations. */
  promos: { code: string; uses: number; maxUses: number }[];
  /** Commandes du site sur les dernières 24 h, et moyenne quotidienne des 14 jours précédents. */
  ordersLast24h: number;
  dailyAverage14d: number;
  /** Commandes jamais arrivées dans la Google Sheet (liaison active, plus de 15 min). */
  sheetMissing: number;
  /** Commandes « À confirmer » depuis plus de `pendingHours`. */
  pendingOld: number;
}

export interface AdminAlertItem {
  /** Clé stable : une alerte déjà envoyée n'est pas renvoyée avant le délai de répétition. */
  key: string;
  level: "warning" | "danger";
  title: string;
  body: string;
  path: string;
}

export function detectAlerts(s: AlertSnapshot, cfg: { lowStock: number; promoUsedPercent: number; pendingHours: number }): AdminAlertItem[] {
  const out: AdminAlertItem[] = [];
  for (const p of s.stock) {
    if (p.soldOut || p.quantity === 0) out.push({ key: `stock-out:${p.slug}`, level: "danger", title: `Rupture : ${p.name}`, body: "L'article n'est plus commandable sur le site.", path: "/admin/stock" });
    else if (p.quantity <= cfg.lowStock) out.push({ key: `stock-low:${p.slug}:${p.quantity}`, level: "warning", title: `Stock bas : ${p.name}`, body: `Il en reste ${p.quantity}.`, path: "/admin/stock" });
  }
  for (const p of s.promos) {
    const used = Math.round((p.uses / p.maxUses) * 100);
    if (p.uses >= p.maxUses) out.push({ key: `promo-done:${p.code}`, level: "warning", title: `Code ${p.code} épuisé`, body: `${p.uses} utilisations sur ${p.maxUses}.`, path: "/admin/promos" });
    else if (used >= cfg.promoUsedPercent) out.push({ key: `promo-almost:${p.code}`, level: "warning", title: `Code ${p.code} presque épuisé`, body: `${p.uses} utilisations sur ${p.maxUses} (${used} %).`, path: "/admin/promos" });
  }
  // Chute des ventes : seulement pour une boutique qui vend régulièrement (au moins 2 commandes par jour en moyenne).
  if (s.dailyAverage14d >= 2 && s.ordersLast24h <= s.dailyAverage14d * 0.3)
    out.push({
      key: "sales-drop",
      level: "danger",
      title: "Chute des commandes",
      body: `${s.ordersLast24h} commande(s) en 24 h, contre ${Math.round(s.dailyAverage14d * 10) / 10} par jour en moyenne. Vérifiez que la page de commande fonctionne et que les publicités tournent.`,
      path: "/admin/statistiques",
    });
  if (s.sheetMissing > 0) out.push({ key: "sheet-missing", level: "danger", title: "Google Sheet en échec", body: `${s.sheetMissing} commande(s) ne sont pas arrivées dans la feuille.`, path: "/admin/google-sheets" });
  if (s.pendingOld > 0) out.push({ key: `pending-old:${s.pendingOld}`, level: "warning", title: "Commandes en attente", body: `${s.pendingOld} commande(s) à confirmer depuis plus de ${cfg.pendingHours} h.`, path: "/admin/commandes?etat=PENDING" });
  return out;
}

/** Alertes à envoyer maintenant : nouvelles, ou déjà envoyées il y a plus de `repeatHours`. */
export function alertsToSend(alerts: AdminAlertItem[], sent: Record<string, string>, now: Date, repeatHours: number): AdminAlertItem[] {
  return alerts.filter((a) => {
    const at = sent[a.key];
    return !at || now.getTime() - new Date(at).getTime() >= repeatHours * 3_600_000;
  });
}
