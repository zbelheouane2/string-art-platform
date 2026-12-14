/** Manifeste de l'application « Deekra admin » (installable sur l'écran d'accueil du téléphone). Public : ne contient rien de privé. */
export const dynamic = "force-static";

export function GET() {
  return Response.json(
    {
      name: "Deekra admin",
      short_name: "Deekra admin",
      description: "Commandes et réglages de la boutique Deekra",
      lang: "fr",
      start_url: "/admin",
      scope: "/admin",
      display: "standalone",
      background_color: "#ffffff",
      theme_color: "#2a1f1a",
      icons: [
        { src: "/icon.png", sizes: "512x512", type: "image/png", purpose: "any" },
        { src: "/apple-icon.png", sizes: "180x180", type: "image/png" },
      ],
    },
    { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=3600" } },
  );
}
