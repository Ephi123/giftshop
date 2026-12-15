// Opens a free Cloudflare quick tunnel to the app on port 3000, then:
//   1. writes the new https address into .env.local (NEXT_PUBLIC_SITE_URL and AUTH_URL),
//   2. reconnects the Telegram bot to it (scripts/setup-telegram.mjs).
// Run with:  npm run tunnel      (keep it open; Ctrl+C closes the tunnel)
// The address changes every time, which is why this does the rest for you.

import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const PORT = process.env.PORT || "3000";
const ENV_FILE = ".env.local";

function saveAddress(url) {
  const raw = existsSync(ENV_FILE) ? readFileSync(ENV_FILE, "utf8") : "";
  const newline = raw.includes("\r\n") ? "\r\n" : "\n";
  let text = raw;
  for (const name of ["NEXT_PUBLIC_SITE_URL", "AUTH_URL"]) {
    const line = new RegExp(`^${name}=.*$`, "m");
    text = line.test(text) ? text.replace(line, `${name}=${url}`) : `${text.replace(/\s*$/, "")}${newline}${name}=${url}${newline}`;
  }
  writeFileSync(ENV_FILE, text);
}

async function waitUntilReachable(url) {
  for (let attempt = 1; attempt <= 30; attempt += 1) {
    try {
      const response = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(15000) });
      if (response.status < 500) return true;
    } catch { /* not yet */ }
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  return false;
}

function start(attempt = 1) {
  console.log(attempt === 1 ? "Opening a Cloudflare tunnel…" : `Trying again (attempt ${attempt})…`);
  const tunnel = spawn("cloudflared", ["tunnel", "--url", `http://localhost:${PORT}`], { shell: process.platform === "win32" });
  let found = false;
  let output = "";

  const read = async (chunk) => {
    const text = chunk.toString();
    output += text;
    const match = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(text);
    if (found || !match) return;
    found = true;
    const url = match[0];
    saveAddress(url);
    console.log(`\n✓ Tunnel address: ${url}`);
    console.log(`✓ Saved in ${ENV_FILE} (NEXT_PUBLIC_SITE_URL and AUTH_URL)`);
    console.log("  Waiting until the address answers…");
    if (!(await waitUntilReachable(url))) {
      console.log("✗ The address doesn't answer yet. Is `npm run dev` running?");
    }
    console.log("  Connecting the Telegram bot…");
    spawnSync(process.execPath, ["scripts/setup-telegram.mjs"], { stdio: "inherit" });
    console.log("\nNow restart `npm run dev` (Ctrl+C, then npm run dev) so it uses the new address.");
    console.log("Keep this window open. Ctrl+C here closes the tunnel.\n");
  };
  tunnel.stdout.on("data", read);
  tunnel.stderr.on("data", read);

  tunnel.on("error", () => {
    console.error("✗ cloudflared isn't installed. Run: winget install --id Cloudflare.cloudflared  (then open a new terminal)");
    process.exit(1);
  });
  tunnel.on("exit", (code) => {
    if (found) {
      console.log("Tunnel closed.");
      process.exit(code ?? 0);
    }
    // Cloudflare sometimes says "429" (too many new tunnels): wait and try again.
    if (/429|Tunnelstore/.test(output) && attempt < 6) {
      console.log("Cloudflare is busy (429). Waiting 20 seconds…");
      setTimeout(() => start(attempt + 1), 20000);
      return;
    }
    console.error(`✗ The tunnel stopped:\n${output.split("\n").slice(-6).join("\n")}`);
    process.exit(code || 1);
  });

  process.once("SIGINT", () => tunnel.kill());
}

start();
