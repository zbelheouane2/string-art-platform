import { getTranslations } from "next-intl/server";
import { Gallery } from "./Gallery";
import { Link } from "@/i18n/navigation";
import { BoardIcon, CardIcon, PhoneCodeIcon, PlusIcon, SpoolIcon, VoiceIcon } from "./Icons";
import { PriceTag } from "./PriceTag";
import { KitFacts } from "./KitFacts";
import { KitBuyBox } from "./KitBuyBox";
import { accessories as configAccessories, type Accessory } from "@/config/catalog";
import { Reassurance } from "./Reassurance";

const INCLUDES = [
  { key: "board", Icon: BoardIcon },
  { key: "thread", Icon: SpoolIcon },
  { key: "code", Icon: PhoneCodeIcon },
  { key: "guide", Icon: VoiceIcon },
  { key: "card", Icon: CardIcon },
] as const;
const ACCORDION = ["box", "photo", "app", "gift"] as const;

/** Album : chaque portrait en fil est suivi de sa photo de départ. */
/** Photos du kit (fournies par le propriétaire) puis rendus réels du logiciel. */
const kit = (name: string, alt: string) => ({ src: `/visuels/kit/${name}.webp`, thumb: `/visuels/kit/${name}-vignette.webp`, alt });
const render = (name: string, alt: string) => ({ src: `/visuels/${name}-fil.webp`, alt });
const GALLERY = [
  kit("bureau", "kitDesk"),
  kit("boite-support", "kitBox"),
  kit("assemblage", "kitAssembly"),
  kit("generateur", "kitGenerator"),
  kit("bobine", "kitSpool"),
  kit("accrocher", "kitHang"),
  kit("fierte", "kitProud"),
  kit("salon", "kitLiving"),
  kit("entree", "kitEntrance"),
  kit("langues", "kitLanguages"),
  kit("notice", "kitNotice"),
  { src: "/visuels/planche-plan.webp", alt: "board" },
  render("femme", "woman"),
  render("haik", "haik"),
  render("grandpere", "grandpa"),
  render("touareg", "tuareg"),
  render("couple", "couple"),
  render("chat", "pet"),
];

/** Bloc d'achat (accueil et page du kit) : galerie qui glisse + colonne d'infos collante. */
export async function ProductSection({
  accessories = configAccessories,
  price,
  provisional = false,
  orderingOpen = false,
  headingLevel = 2,
}: {
  /** Options proposées (prix lus en base par la page). */
  accessories?: readonly Accessory[];
  price: string | null;
  provisional?: boolean;
  orderingOpen?: boolean;
  headingLevel?: 1 | 2;
}) {
  const t = await getTranslations("shop");
  const Heading = headingLevel === 1 ? "h1" : "h2";
  return (
    <section className="section bg-cream product" id="acheter" aria-labelledby="shop-title">
      <div className="wrap shop-grid">
        <div data-reveal>
          <Gallery
            images={GALLERY.map((g) => ({ src: g.src, thumb: "thumb" in g ? g.thumb : undefined, alt: t(`galleryAlt.${g.alt}`) }))}
          />
        </div>
        <div className="shop-info" data-reveal style={{ ["--i" as string]: 1 }}>
          <Heading id="shop-title">{t("title")}</Heading>
          <div className="shop-price-row">
            {price ? <PriceTag className="shop-price" value={price} /> : <p className="shop-price">{t("priceSoon")}</p>}
            {price && provisional && <p className="shop-price-note">{t("priceProvisional")}</p>}
          </div>
          <KitFacts />
          <p className="shop-lead">{t("lead")}</p>
          <p className="shop-desc">{t("description")}</p>
          <h3>{t("includesTitle")}</h3>
          {/* Contenu du kit : icônes en ligne, libellé court dessous (texte complet pour les lecteurs d'écran). */}
          <ul className="kit-includes">
            {INCLUDES.map(({ key, Icon }) => (
              <li key={key} title={t(`includes.${key}`)}>
                <span className="kit-includes-icon">
                  <Icon />
                </span>
                <span aria-hidden="true">{t(`includesShort.${key}`)}</span>
                <span className="visually-hidden">{t(`includes.${key}`)}</span>
              </li>
            ))}
          </ul>
          {price && orderingOpen ? (
            <KitBuyBox accessories={accessories} />
          ) : (
            <button type="button" className="btn btn-primary btn-lg btn-block" disabled data-buy-anchor>
              {t("ctaSoon")}
            </button>
          )}
          <Reassurance />
          <p className="shop-note">
            <Link href="/activer">{t("haveCode")}</Link>
          </p>
          <p className="shop-note">
            {t("abroad")} <Link href={{ pathname: "/commander", query: { cadeau: "1" } }}>{t("abroadGift")}</Link>
            {" · "}
            <Link href="/numerique">{t("abroadDigital")}</Link>
          </p>
          <p className="shop-note">{t("payment")}</p>
          <div className="faq-list shop-accordion">
            {ACCORDION.map((k) => (
              <details key={k}>
                <summary>
                  {t(`accordion.${k}.q`)}
                  <PlusIcon />
                </summary>
                <p>{t(`accordion.${k}.a`)}</p>
              </details>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
