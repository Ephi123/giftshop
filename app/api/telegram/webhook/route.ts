import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { setTelegramNotifications } from "../../../lib/server/notificationTelegram";

// Telegram sends every message people write to the Mesob bot here (set up with
// scripts/setup-telegram.mjs). The bot answers with a button that opens the shop
// inside Telegram as a Mini App. Telegram signs each call with TELEGRAM_WEBHOOK_SECRET.

type Update = { message?: { chat?: { id?: number; type?: string }; text?: string; contact?: unknown; from?: { id?: number; language_code?: string } } };

function fromTelegram(request: Request): boolean {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET || "";
  const given = request.headers.get("x-telegram-bot-api-secret-token") || "";
  if (!secret || given.length !== secret.length) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(secret));
}

function siteUrl(): string | null {
  const url = (process.env.NEXT_PUBLIC_SITE_URL || "").trim().replace(/\/+$/, "");
  return /^https:\/\//i.test(url) ? url : null; // Telegram opens only https pages
}

export async function POST(request: Request) {
  if (!fromTelegram(request)) return NextResponse.json({ ok: false }, { status: 401 });
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const site = siteUrl();
  const update = (await request.json().catch(() => null)) as Update | null;
  const chatId = update?.message?.chat?.id;
  // Always 200, or Telegram keeps sending the same message again.
  // A shared phone number (from "Continue with Telegram") needs no answer.
  if (!token || !site || !chatId || update?.message?.contact) return NextResponse.json({ ok: true });

  const command = (update?.message?.text || "").trim().split(/[\s@]/)[0].toLowerCase();
  const fromId = update?.message?.from?.id;
  let notice = "";
  if ((command === "/stop" || command === "/notify") && fromId && update?.message?.chat?.type === "private") {
    const on = command === "/notify";
    const linked = await setTelegramNotifications(String(fromId), on).catch(() => null);
    notice = linked === null
      ? "That didn't work. Please try again.\n\nአልተሳካም። እባክዎ እንደገና ይሞክሩ።"
      : !linked
      ? "Sign up in the shop with “Continue with Telegram” first, then your notifications come here.\n\nመጀመሪያ በሱቁ ውስጥ “በቴሌግራም ይቀጥሉ” ብለው ይመዝገቡ፤ ከዚያ ማሳወቂያዎችዎ እዚህ ይደርሳሉ።"
      : on
      ? "Your Mesob notifications will come here again. Send /stop to turn them off.\n\nየመሶብ ማሳወቂያዎችዎ እንደገና እዚህ ይደርሳሉ። ለማቆም /stop ይላኩ።"
      : "Mesob notifications are off here. Send /notify to turn them back on.\n\nየመሶብ ማሳወቂያዎች እዚህ ጠፍተዋል። መልሰው ለማብራት /notify ይላኩ።";
  }
  const text = notice ? notice : command === "/help"
    ? "Tap “Open Mesob” to buy products or book a service, for yourself or someone else. You can add a private video or voice message to a gift. Pay with Chapa. Your notifications come here too (/stop turns them off).\n\n“መሶብን ክፈት” የሚለውን ይጫኑ፤ ለራስዎ ወይም ለሌላ ሰው ምርት ይግዙ ወይም አገልግሎት ይያዙ። ለስጦታ የግል ቪዲዮ ወይም የድምፅ መልዕክት ማከል ይችላሉ። በቻፓ ይክፈሉ። ማሳወቂያዎችዎም እዚህ ይደርሳሉ (ለማቆም /stop)።"
    : "Welcome to Mesob (መሶብ) — products, services and gifts in one place. Tap the button to open the shop.\n\nእንኳን ወደ መሶብ በደህና መጡ — ምርቶች፣ አገልግሎቶች እና ስጦታዎች በአንድ ቦታ። ሱቁን ለመክፈት ቁልፉን ይጫኑ።";
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        reply_markup: { inline_keyboard: [[{ text: "🛍 Open Mesob · መሶብን ክፈት", web_app: { url: site } }]] },
      }),
      cache: "no-store",
    });
  } catch (error) {
    console.error("[mesbo] Telegram reply failed:", error instanceof Error ? error.message : error);
  }
  return NextResponse.json({ ok: true });
}
