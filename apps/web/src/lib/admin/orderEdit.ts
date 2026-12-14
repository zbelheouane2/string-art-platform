/**
 * Totaux d'une commande corrigée dans l'admin (calcul pur, testable).
 * La remise déjà accordée est gardée, mais jamais au-delà du montant des articles.
 */
export function orderTotals(items: { unitPriceMinor: number; quantity: number }[], discountMinor: number, feeMinor: number | null): { itemsMinor: number; discountMinor: number; totalMinor: number } {
  const itemsMinor = items.reduce((s, i) => s + i.unitPriceMinor * i.quantity, 0);
  const discount = Math.min(Math.max(0, discountMinor), itemsMinor);
  return { itemsMinor, discountMinor: discount, totalMinor: itemsMinor - discount + (feeMinor ?? 0) };
}
