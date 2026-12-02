"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

/** Même seuil que la feuille de style (`min-width: 60rem`). */
const DESKTOP = "(min-width: 60rem)";

/**
 * Barre d'achat fixée en bas de l'écran.
 *
 * - Téléphone : apparaît quand le client a défilé au-delà de l'élément `watchId` (boutons du haut),
 *   jamais à l'arrivée sur la page (audit d'affichage : la barre doublait le bouton et cachait le titre).
 * - Ordinateur : apparaît seulement quand le client a défilé au-delà d'un bouton d'achat
 *   (éléments marqués `data-buy-anchor` : « Offrir le kit », « Ajouter au panier »…)
 *   et se cache dès qu'un de ces boutons est de nouveau visible, pour ne jamais doubler le bouton.
 */
export function StickyBar({ watchId, price, orderingOpen = false }: { watchId: string; price: string | null; orderingOpen?: boolean }) {
  const t = useTranslations("sticky");
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const desktop = window.matchMedia(DESKTOP);
    const watched = document.getElementById(watchId);
    const anchors = Array.from(document.querySelectorAll<HTMLElement>("[data-buy-anchor]"));
    // Dernier état connu de chaque élément suivi : visible à l'écran, ou déjà dépassé (au-dessus).
    const state = new Map<Element, { inView: boolean; passed: boolean }>();

    const update = () => {
      if (desktop.matches) {
        const seen = anchors.map((a) => state.get(a)).filter((s) => s !== undefined);
        setVisible(seen.length > 0 && seen.every((s) => !s.inView) && seen.some((s) => s.passed));
      } else {
        const s = watched ? state.get(watched) : undefined;
        setVisible(s ? !s.inView && s.passed : false);
      }
    };

    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const top = e.rootBounds?.top ?? 0;
        state.set(e.target, { inView: e.isIntersecting, passed: !e.isIntersecting && e.boundingClientRect.bottom <= top });
      }
      update();
    });
    if (watched) io.observe(watched);
    for (const a of anchors) io.observe(a);
    desktop.addEventListener("change", update);
    return () => {
      io.disconnect();
      desktop.removeEventListener("change", update);
    };
  }, [watchId]);

  return (
    <div className="sticky-bar" data-visible={visible} aria-hidden={!visible} inert={!visible}>
      <div className="sticky-inner">
        <img src="/visuels/dame-fil.webp" alt="" width={48} height={48} className="sticky-thumb" />
        <div className="sticky-text">
          <strong>{t("name")}</strong>
          {price && <span className="sticky-price">{price}</span>}
        </div>
        {price && orderingOpen ? (
          <Link className="btn btn-primary sticky-cta" href="/commander">
            <span className="sticky-cta-mobile">{t("cta")}</span>
            <span className="sticky-cta-desktop">{t("ctaDesktop")}</span>
          </Link>
        ) : (
          <a className="btn btn-primary sticky-cta" href="#acheter">
            {t("ctaSoon")}
          </a>
        )}
      </div>
    </div>
  );
}
