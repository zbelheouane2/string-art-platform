"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { formatPrice } from "@/lib/price";
import { promoHeadline, promoTimeLeft } from "@/lib/promoRules";
import type { PublicPromo } from "@/lib/promo";

/** Code refermé par le visiteur : un nouveau code réapparaît, le même ne revient pas. */
const DISMISS_KEY = "deekra-promo-dismissed";
/** Pages où le badge gênerait (guide de montage plein écran, activation, confirmation). */
const HIDDEN_ON = ["/guide", "/activer", "/commande/"];

function readDismissed(): string | null {
  try {
    return localStorage.getItem(DISMISS_KEY);
  } catch {
    return null;
  }
}

/**
 * Fine bande jaune en haut de page : annonce le code promo coché « Afficher sur le site »
 * dans l'admin. Dans le flux de la page (elle part avec le défilement et ne recouvre
 * jamais le contenu). Un clic ouvre le détail (code à copier, conditions, compte à
 * rebours) ; la croix la masque pour de bon.
 */
export function PromoBadge({ promo, orderingOpen }: { promo: PublicPromo; orderingOpen: boolean }) {
  const t = useTranslations("promoBadge");
  const locale = useLocale();
  const pathname = usePathname();
  // Affichée dès le rendu serveur (pas de saut de mise en page) ; masquée au chargement si déjà refermée.
  const [shown, setShown] = useState(true);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState<Date | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (readDismissed() === promo.code) setShown(false);
  }, [promo.code]);

  // Compte à rebours : rafraîchi chaque minute.
  useEffect(() => {
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  // Échap ou clic ailleurs : le détail se referme.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  const dismiss = useCallback(() => {
    setShown(false);
    setOpen(false);
    try {
      localStorage.setItem(DISMISS_KEY, promo.code);
    } catch {
      /* navigation privée : le badge reviendra à la prochaine visite */
    }
  }, [promo.code]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(promo.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* presse-papiers refusé : le code reste lisible et sélectionnable */
    }
  };

  const left = now ? promoTimeLeft(promo.endsAt, now) : null;
  if (!shown || HIDDEN_ON.some((p) => pathname.startsWith(p))) return null;
  // L'offre vient de se terminer pendant la visite.
  if (now && promo.endsAt && new Date(promo.endsAt) <= now) return null;

  const h = promoHeadline(promo);
  const headline =
    h.type === "percent"
      ? t("percent", { value: h.value })
      : h.type === "amount"
        ? t("amount", { amount: formatPrice({ amountMinor: h.amountMinor, currency: h.currency }, locale) })
        : t("freeShipping");
  const scope = h.type === "freeShipping" ? null : t(`scope.${promo.scope}`);
  const time = left
    ? left.days > 0
      ? t("timeDays", { days: left.days, hours: left.hours })
      : t("timeHours", { hours: left.hours, minutes: left.minutes })
    : null;

  return (
    <div ref={rootRef} className="promo-badge" data-open={open}>
      {open && (
        <div className="promo-panel" role="dialog" aria-labelledby="promo-panel-title">
          <p className="promo-panel-eyebrow">{t("title")}</p>
          <p id="promo-panel-title" className="promo-panel-title">
            {headline}
            {scope && <span> {scope}</span>}
          </p>
          <p className="promo-panel-lead">{t("useCode")}</p>
          <div className="promo-code-row">
            <code className="promo-code">{promo.code}</code>
            <button type="button" className="promo-copy" onClick={copy}>
              {copied ? t("copied") : t("copy")}
            </button>
          </div>
          {promo.minOrderMinor !== null && (
            <p className="promo-panel-note">{t("minimum", { min: formatPrice({ amountMinor: promo.minOrderMinor, currency: promo.currency ?? "DZD" }, locale) })}</p>
          )}
          {time && <p className="promo-panel-note promo-panel-time">{t("endsIn", { time })}</p>}
          {orderingOpen && (
            <Link className="btn btn-primary promo-cta" href={{ pathname: "/commander", query: { promo: promo.code } }} onClick={() => setOpen(false)}>
              {t("cta")}
            </Link>
          )}
        </div>
      )}
      <div className="promo-chip">
        <button type="button" className="promo-open" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <span className="promo-headline">{headline}</span>
          {scope && <span className="promo-scope">{scope}</span>}
          {time && <span className="promo-time">{t("timeShort", { time })}</span>}
          <span className="promo-more">{t("seeCode")}</span>
        </button>
        <button type="button" className="promo-close" aria-label={t("close")} onClick={dismiss}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </div>
  );
}
