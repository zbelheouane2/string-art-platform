"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { CartButton } from "./Cart";
import { CloseIcon, MenuIcon } from "./Icons";
import { LanguageMenu } from "./LanguageMenu";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { Logo } from "./Logo";
import { TextSizeMenu } from "./TextSizeMenu";

const LINKS = [
  { href: { pathname: "/", hash: "acheter" }, key: "kit" },
  { href: { pathname: "/kit" }, key: "kitPage" },
  { href: { pathname: "/", hash: "comment" }, key: "how" },
  { href: { pathname: "/", hash: "cadeaux" }, key: "gift" },
  { href: { pathname: "/", hash: "faq" }, key: "faq" },
  { href: { pathname: "/livraison" }, key: "delivery" },
  { href: { pathname: "/suivi" }, key: "track" },
  { href: { pathname: "/contact" }, key: "contact" },
  { href: { pathname: "/activer" }, key: "code" },
  { href: { pathname: "/guide/demo" }, key: "guideDemo" },
] as const;

/** Menu horizontal (ordinateur), sur la même ligne que le logo, la langue et le panier. */
const BAR = [
  { href: { pathname: "/kit" }, key: "kit" },
  { href: { pathname: "/", hash: "comment" }, key: "how" },
  { href: { pathname: "/", hash: "cadeaux" }, key: "gift" },
  { href: { pathname: "/", hash: "faq" }, key: "faq" },
  { href: { pathname: "/livraison" }, key: "delivery" },
  { href: { pathname: "/contact" }, key: "contact" },
  { href: { pathname: "/suivi" }, key: "track" },
  { href: { pathname: "/activer" }, key: "code" },
] as const;

export function SiteHeader() {
  const t = useTranslations("nav");
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(false);

  // Audit d'affichage : l'en-tête se range quand on descend et revient dès qu'on remonte,
  // pour laisser l'écran au contenu. Toujours visible en haut de page.
  useEffect(() => {
    let last = window.scrollY;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const y = window.scrollY;
        const delta = y - last;
        if (y < 120) setHidden(false);
        else if (delta > 6) setHidden(true);
        else if (delta < -6) setHidden(false);
        if (Math.abs(delta) > 6 || y < 120) last = y;
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  // Le menu tient dans l'écran (même texte agrandi) et défile à l'intérieur.
  const drawerRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = drawerRef.current;
    if (!open || !el) return;
    const fit = () => {
      el.style.maxBlockSize = `${Math.max(160, window.innerHeight - el.getBoundingClientRect().top)}px`;
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <header className="site-header" data-hidden={hidden && !open} onFocusCapture={() => setHidden(false)}>
      <div className="wrap header-row">
        <div className="header-start">
          <button
            type="button"
            className="icon-btn"
            aria-expanded={open}
            aria-controls="nav-drawer"
            aria-label={open ? t("close") : t("menu")}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <CloseIcon /> : <MenuIcon />}
          </button>
          {/* Téléphone : accès direct au générateur pour ceux qui ont déjà le kit. */}
          <Link href="/activer" className="header-code">
            <span className="header-code-long">{t("code")}</span>
            <span className="header-code-short">{t("codeShort")}</span>
          </Link>
        </div>
        <Link href="/" className="header-logo">
          <Logo />
        </Link>
        {/* Ordinateur : menu sur la même ligne que le logo, la langue et le panier. */}
        <nav className="header-nav" aria-label={t("main")}>
          <ul>
            {BAR.map((l) => (
              <li key={l.key}>
                <Link href={l.href}>{t(l.key)}</Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="header-end">
          <TextSizeMenu />
          <LanguageMenu />
          <CartButton />
        </div>
      </div>
      {open && (
        <nav ref={drawerRef} id="nav-drawer" className="nav-drawer" aria-label={t("menu")}>
          <ul className="wrap">
            {LINKS.map((l) => (
              <li key={l.key}>
                <Link href={l.href} onClick={() => setOpen(false)}>
                  {t(l.key)}
                </Link>
              </li>
            ))}
          </ul>
          <div className="wrap drawer-lang">
            <LanguageSwitcher />
            <TextSizeMenu inline />
          </div>
        </nav>
      )}
    </header>
  );
}
