// Sends one test SMS through AfroMessage using the settings in .env.local.
// Usage: node scripts/test-sms.mjs 0912345678 ["optional message"]
//        add --no-sender to try without AFROMESSAGE_SENDER (the account's default sender).
// It prints AfroMessage's full reply, so you can see why a send was refused.
import { readFileSync, existsSync } from "node:fs";

for (const file of [".env.local", ".env"]) {
  if (!existsSync(file)) continue;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}

const args = process.argv.slice(2);
const noSender = args.includes("--no-sender");
const [rawPhone, ...words] = args.filter((arg) => arg !== "--no-sender");
if (!rawPhone) {
  console.error("Usage: node scripts/test-sms.mjs 0912345678 [\"message\"]");
  process.exit(1);
}
let to = rawPhone.replace(/[\s().-]/g, "");
if (/^0[79]\d{8}$/.test(to)) to = `+251${to.slice(1)}`;
else if (/^[79]\d{8}$/.test(to)) to = `+251${to}`;
else if (/^251[79]\d{8}$/.test(to)) to = `+${to}`;
if (!/^\+[1-9]\d{6,14}$/.test(to)) {
  console.error(`"${rawPhone}" isn't a phone number I can send to.`);
  process.exit(1);
}

const token = process.env.AFROMESSAGE_TOKEN?.trim();
if (!token) {
  console.error("AFROMESSAGE_TOKEN is empty in .env.local. Copy the token from your AfroMessage dashboard first.");
  process.exit(1);
}
const endpoint = process.env.AFROMESSAGE_SEND_URL?.trim() || "https://api.afromessage.com/api/send";
const sender = noSender ? "" : process.env.AFROMESSAGE_SENDER?.trim();
const from = process.env.AFROMESSAGE_IDENTIFIER_ID?.trim();
const message = words.join(" ") || "Mesbo test message: AfroMessage is set up correctly.";

console.log(`Sending to ${to} via ${endpoint}`);
console.log(`  sender name: ${sender || "(account default)"}   identifier id: ${from || "(account default)"}`);

const response = await fetch(endpoint, {
  method: "POST",
  headers: { Accept: "application/json", Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  body: JSON.stringify({ to, message, ...(from ? { from } : {}), ...(sender ? { sender } : {}) }),
  signal: AbortSignal.timeout(20_000),
});
const body = await response.text();
console.log(`HTTP ${response.status}`);
console.log(body);
let ok = false;
try { ok = response.ok && JSON.parse(body).acknowledge === "success"; } catch { /* not JSON */ }
console.log(ok ? "\n✓ AfroMessage accepted the SMS. Set SMS_PROVIDER=afromessage and restart the server." : "\n✗ AfroMessage did not accept the SMS. See the reply above.");
process.exit(ok ? 0 : 1);
