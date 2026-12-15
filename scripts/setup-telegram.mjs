// Connects the Mesob Telegram bot to the site. Run once after deploying, and again if the
// site's address changes:   node scripts/setup-telegram.mjs
//
// Needs in .env.local (or the environment): TELEGRAM_BOT_TOKEN (from @BotFather),
// TELEGRAM_WEBHOOK_SECRET (any long random text) and NEXT_PUBLIC_SITE_URL (https).
// It sets: where Telegram sends messages, the bot's commands, and the "Shop" button
// beside the message box that opens the shop as a Mini App.

import { existsSync, readFileSync } from "node:fs";

const env = { ...process.env };
for (const file of [".env", ".env.local"]) {
  if (!existsSync(file)) continue;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (match && !process.env[match[1]]) env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}

const token = env.TELEGRAM_BOT_TOKEN;
const secret = env.TELEGRAM_WEBHOOK_SECRET;
const site = (env.NEXT_PUBLIC_SITE_URL || "").replace(/\/+$/, "");
const problems = [];
if (!token) problems.push("TELEGRAM_BOT_TOKEN is missing (get it from @BotFather).");
if (!secret || !/^[A-Za-z0-9_-]{16,256}$/.test(secret)) problems.push("TELEGRAM_WEBHOOK_SECRET must be 16+ letters, digits, _ or -.");
if (!/^https:\/\//.test(site) || /localhost|127\.0\.0\.1/.test(site)) problems.push("NEXT_PUBLIC_SITE_URL must be the public https address of the site.");
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}

async function call(method, body) {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  console.log(`${result.ok ? "✓" : "✗"} ${method}${result.ok ? "" : `: ${result.description || response.status}`}`);
  if (!result.ok) process.exitCode = 1;
  return result;
}

const me = await call("getMe", {});
if (me.ok) console.log(`  Bot: @${me.result.username}`);
await call("setWebhook", {
  url: `${site}/api/telegram/webhook`,
  secret_token: secret,
  allowed_updates: ["message"],
  drop_pending_updates: true,
});
await call("setMyCommands", {
  commands: [
    { command: "start", description: "Open the Mesob shop" },
    { command: "shop", description: "Open the Mesob shop" },
    { command: "help", description: "How Mesob works" },
    { command: "stop", description: "Stop notifications here" },
    { command: "notify", description: "Get notifications here again" },
  ],
});
await call("setChatMenuButton", { menu_button: { type: "web_app", text: "Shop", web_app: { url: site } } });
// Shown in the empty chat before someone taps Start (up to 512 characters).
await call("setMyDescription", {
  description: `🛍 መሶብ — ለራስዎ ወይም ለሚወዱት ሰው ምርቶችን ይግዙ፣ አገልግሎቶችን ይያዙ። ስጦታ ሲልኩ የቪዲዮ ወይም የድምፅ መልዕክት ማከል ይችላሉ። በቻፓ ይክፈሉ፤ የትዕዛዝዎ ሁኔታ እዚህ ይደርስዎታል።

🛍 Mesob — buy products and book services, for yourself or someone you love. Sending a gift? Add your own video or voice message. Pay with Chapa and get your order updates right here.

👇 Start የሚለውን ይጫኑ · Tap Start`,
});
// Shown on the bot's profile page (up to 120 characters).
await call("setMyShortDescription", {
  short_description: "Shop products, book services and send gifts in Ethiopia. ምርቶችን ይግዙ፣ አገልግሎት ይያዙ፣ ስጦታ ይላኩ።",
});
console.log(`\nDone. Open the bot in Telegram and tap Start, or the "Shop" button.`);
