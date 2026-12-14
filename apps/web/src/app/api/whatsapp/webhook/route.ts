import { NextResponse, after } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { getSetting } from "@/lib/settings";
import { handleWhatsappEvents } from "@/lib/notify/whatsapp";
import { parseWebhook, verifySignature } from "@/lib/notify/whatsappCloud";

export const dynamic = "force-dynamic";

/** Taille maximale acceptée pour une notification de Meta. */
const MAX_BODY = 256 * 1024;

function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Vérification de l'adresse par Meta (abonnement au webhook). */
export async function GET(req: Request) {
  const s = await getSetting("whatsapp");
  const q = new URL(req.url).searchParams;
  const token = q.get("hub.verify_token") ?? "";
  const challenge = q.get("hub.challenge") ?? "";
  if (q.get("hub.mode") === "subscribe" && s.verifyToken && sameSecret(token, s.verifyToken) && /^[\w-]{1,200}$/.test(challenge)) {
    return new NextResponse(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return new NextResponse("Forbidden", { status: 403 });
}

/** Notifications signées de Meta : états de remise et réponses des clients. */
export async function POST(req: Request) {
  const s = await getSetting("whatsapp");
  if (!s.enabled || !s.appSecret) return new NextResponse("Not configured", { status: 404 });
  const raw = await req.text();
  if (raw.length > MAX_BODY) return new NextResponse("Too large", { status: 413 });
  if (!verifySignature(raw, req.headers.get("x-hub-signature-256"), s.appSecret)) return new NextResponse("Bad signature", { status: 401 });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new NextResponse("Bad JSON", { status: 400 });
  }
  const events = parseWebhook(body);
  // Réponse immédiate à Meta (sinon il renvoie la notification), traitement ensuite.
  after(() => handleWhatsappEvents(events).catch((e) => console.error("[whatsapp] notification non traitée", e instanceof Error ? e.name : "")));
  return NextResponse.json({ ok: true });
}
