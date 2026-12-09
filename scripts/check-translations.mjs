// Lists English UI text passed to t("...") that has no Amharic translation in
// app/lib/i18n/am.ts. Run: node scripts/check-translations.mjs [--all]
// With --all it prints every key found (useful when writing translations).

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.(tsx?|mjs)$/.test(name) && !path.includes(`i18n${"\\"}am.ts`) && !path.includes("i18n/am.ts")) files.push(path);
  }
})(join(root, "app"));

const keys = new Set();
// t("...") calls, plus tKey("...") marking text that is translated later via t(variable).
const call = /\b(?:t|tKey)\(\s*("(?:[^"\\]|\\.)*")/g;
for (const file of files) {
  const source = readFileSync(file, "utf8");
  for (const match of source.matchAll(call)) keys.add(JSON.parse(match[1]));
}
// Validation messages are shown through t() by FieldError.
const validation = readFileSync(join(root, "app/lib/validation.ts"), "utf8");
for (const match of validation.matchAll(/"([A-Z][^"]*[.?!])"/g)) keys.add(match[1]);

// Messages only the admin and delivery screens show; those screens stay in English.
const adminOnly = new Set([
  "Assign a delivery person before marking the order shipped.",
  "Choose a delivery status.",
  "Each size should appear only once.",
  "Enter a price.",
  "Enter how many are in stock (0 or more).",
  "Give every colour option a name.",
  "Give the account at least one access role.",
  "Stock must be a whole number of 0 or more.",
  "That price is too high. Check the amount.",
  "That stock quantity is too high.",
  "The price must be greater than zero.",
  "Use at most two decimal places.",
  "Use letters, numbers, spaces, - _ / # only.",
]);
for (const key of adminOnly) keys.delete(key);

const amSource = readFileSync(join(root, "app/lib/i18n/am.ts"), "utf8");
const translated = new Set([...amSource.matchAll(/^\s*("(?:[^"\\]|\\.)*")\s*:/gm)].map((m) => JSON.parse(m[1])));

const all = process.argv.includes("--all");
const missing = [...keys].filter((key) => all || !translated.has(key)).sort();
for (const key of missing) console.log(JSON.stringify(key));
console.error(`${keys.size} keys, ${missing.length} ${all ? "listed" : "without a translation"}`);
process.exitCode = !all && missing.length ? 1 : 0;
