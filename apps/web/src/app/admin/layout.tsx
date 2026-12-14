import type { Metadata, Viewport } from "next";
import { DM_Sans } from "next/font/google";
import "@/styles/tokens.css";
import "./admin.css";
import { AdminServiceWorker } from "./_ui/AdminServiceWorker";

const dmSans = DM_Sans({ subsets: ["latin"], variable: "--font-dm-sans", display: "swap" });

export const metadata: Metadata = {
  title: "Admin — Deekra",
  robots: { index: false, follow: false },
  // Installable sur l'écran d'accueil (Android, iPhone) : notifications de commandes.
  manifest: "/admin/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Deekra admin", statusBarStyle: "default" },
};

export const viewport: Viewport = { themeColor: "#2a1f1a" };

/** Espace admin (français uniquement), séparé du site public. */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" dir="ltr" className={dmSans.variable}>
      <body className="admin">
        {children}
        <AdminServiceWorker />
      </body>
    </html>
  );
}
