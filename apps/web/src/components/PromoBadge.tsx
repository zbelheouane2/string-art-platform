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
/** Éléments fixés en bas de l'écran au-dessus desquels le badge se place. */
const BOTTOM_BARS = ".sticky-bar, .consent";

function readDismissed(): string | null {
  try {
    return localStorage.getItem(DISMISS_KEY);
  } catch {
    return null;
  }
}

/** Hauteur occupée en bas de l'écran par la barre d'achat ou le bandeau de consentement. */
function bottomLift(): number {
  let lift = 0;
  document.querySelectorAll<HTMLElement>(BOTTOM_BARS).forEach((el) => {
    if (getComputedStyle(el).display === "none") return;
    // La barre d'achat glisse hors de l'écran quand elle est masquée : on lit son état, pas sa position animée.
    if (el.classList.contains("sticky-bar") && el.dataset.visible !== "true") return;
    const r = el.getBoundingClientRect();
    if (el.classList.contains("sticky-bar")) lift = Math.max(lift, r.height);
    else if (r.top < window.innerHeight) lift = Math.max(lift, window.innerHeight - r.top);
  });
  return Math.round(lift);
}

/**
 * Badge jaune en bas à gauche (à droite en arabe) : annonce le code promo coché
 * « Afficher sur le site » dans l'admin. Un clic ouvre le détail (code à copier,
 * conditions, compte à rebours les derniers jours) ; la croix le masque pour de bon.
 */
export function PromoBadge({ promo, orderingOpen }: { promo: PublicPromo; orderingOpen: boolean }) {
  const t = useTranslations("promoBadge");
  const locale = useLocale();
  const pathname = usePathname();
  const [shown, setShown] = useState(false);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [lift, setLift] = useState(0);
  const [now, setNow] = useState<Date | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // Apparition après un court délai (pas d'agression à l'ouverture de la page), sauf si déjà refermé.
  useEffect(() => {
    if (readDismissed() === promo.code) return;
    const id = window.setTimeout(() => setShown(true), 1200);
    return () => window.clearTimeout(id);
  }, [promo.code]);

  // Compte à rebours : rafraîchi chaque minute.
  useEffect(() => {
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  // Se place au-dessus de la barre d'achat ou du bandeau de consentement quand ils sont visibles.
  useEffect(() => {
    if (!shown) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setLift(bottomLift()));
    };
    update();
    const mo = new MutationObserver(update);
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-visible", "class", "style"] });
    window.addEventListener("resize", update);
    return () => {
      cancelAnimationFrame(frame);
      mo.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [shown, pathname]);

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
    <div ref={rootRef} className="promo-badge" style={{ "--promo-lift": `${lift}px` } as React.CSSProperties} data-open={open}>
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
        <button type="button" className="promo-open" aria-expanded={open} aria-label={t("open", { offer: headline })} onClick={() => setOpen((o) => !o)}>
          <span className="promo-headline">{headline}</span>
          {time && <span className="promo-time">{t("timeShort", { time })}</span>}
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
