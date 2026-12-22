// Builds app/lib/homeTexts.ts: every fixed text on the home page, by section, for Admin → Home page
// (where each can be changed for an event). Run after changing the home page's words:
//   node scripts/extract-home-texts.mjs

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFileSync(`${root}${path}`, "utf8").replace(/\r\n/g, "\n");
const keysIn = (text) => [...text.matchAll(/\bt\(\s*"((?:[^"\\]|\\.)*)"/g)].map((match) => JSON.parse(`"${match[1]}"`));

const groups = [
  { id: "top", label: "Top strip" },
  { id: "hero", label: "Opening section" },
  { id: "promises", label: "Three promises" },
  { id: "shop", label: "Shop" },
  { id: "packages", label: "Packages" },
  { id: "services", label: "Services" },
  { id: "shops", label: "Shops and services" },
  { id: "feelings", label: "Words that carry the whole heart" },
  { id: "songs", label: "Songs" },
  { id: "story", label: "Some things are better heard" },
  { id: "footer", label: "Footer" },
].map((group) => ({ ...group, keys: [] }));
const add = (id, keys) => {
  const group = groups.find((item) => item.id === id);
  for (const key of keys) if (!groups.some((item) => item.keys.includes(key))) group.keys.push(key);
};

// The home page itself, from the page down to the footer (not the bag or the checkout).
const page = read("app/page.tsx");
const start = page.indexOf("  return (\n    <main");
const end = page.indexOf("{finderOpen &&", start);
const markers = [
  [/className="announcement"/, "top"], [/className="hero"/, "hero"], [/className="promise-strip"/, "promises"],
  [/className="shop-section"/, "shop"], [/className="feelings-section"/, "feelings"], [/className="music-section"/, "songs"],
  [/className="keepsake-section"/, "story"], [/className="site-footer"/, "footer"],
];
let current = "top";
for (const line of page.slice(start, end).split("\n")) {
  for (const [pattern, id] of markers) if (pattern.test(line)) current = id;
  add(current, keysIn(line));
}
// Its sections that live in components of their own.
const part = (path, from) => { const text = read(path); return from ? text.slice(text.indexOf(from)) : text; };
add("hero", keysIn(part("app/components/HeroBestSellers.tsx")));
add("packages", keysIn(part("app/components/PackagesSection.tsx", "export default function PackagesSection")));
add("services", keysIn(part("app/components/ServicesSection.tsx", "export default function ServicesSection")));
add("shops", keysIn(part("app/components/Sellers.tsx", "export default function SellersSection")));

const body = groups.filter((group) => group.keys.length)
  .map((group) => `  { id: ${JSON.stringify(group.id)}, label: ${JSON.stringify(group.label)}, keys: [\n${group.keys.map((key) => `    ${JSON.stringify(key)},`).join("\n")}\n  ] },`)
  .join("\n");
writeFileSync(`${root}app/lib/homeTexts.ts`, `// Made by scripts/extract-home-texts.mjs: the home page's fixed texts, by section. Don't edit by hand.

export const homeTextGroups: { id: string; label: string; keys: string[] }[] = [
${body}
];

export const homeTextKeys = new Set(homeTextGroups.flatMap((group) => group.keys));
`);
console.log(groups.map((group) => `${group.id}: ${group.keys.length}`).join(", "));
