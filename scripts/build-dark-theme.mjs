// Builds app/theme-dark.css from app/globals.css.
//
// globals.css colours things directly (several hundred literal colours), so
// instead of hand-writing a dark twin for every rule this script copies each
// rule that sets a colour, flips the colour's lightness (keeping its hue), and
// scopes the copy to html[data-theme="dark"]. Run it after changing colours in
// globals.css:   node scripts/build-dark-theme.mjs
//
// Rules listed in KEEP stay as they are in dark mode (things drawn on top of
// photos, QR codes that must stay dark-on-light, the Ethiopian flag band...).

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import postcss from "postcss";

const root = fileURLToPath(new URL("..", import.meta.url));
const source = readFileSync(`${root}app/globals.css`, "utf8");

// Selectors (substrings) whose colours must not change in dark mode.
const KEEP = [
  "qr",                // QR codes: scanners need dark modules on a light background
  "ethiopian-band",    // flag colours
  "confetti", "petal",
  "location-pin",      // map pin drawn on top of the map tiles
  "driver-dot", "route-navigate", // driver's position and the blue Navigate button
  "photo-caption", "image-overlay", "hero-image", "scan-frame", "scan-video",
  "reveal-photo",
  "hero-slide",         // product photos with their own background colours
  "viz",                // sales charts: dark colours chosen and validated by hand
  "modal-backdrop",    // the dim layer behind pop-ups stays dark
  "::backdrop", "data-network", // the same for the Share window, and the networks' own colours
  "admin-needs button.waiting b", // the red count on what waits for the admin stays red with white
  "song-play-button",   // white play icon on the woven band's green, which stays
  "contact-bubble-button", // the round Talk to us button keeps Mesob's deep green, so its 💬 shows
];

// Declarations containing any of these values are left alone (flag stripes).
const KEEP_VALUES = ["#17874c", "#2f7d4a"];

// Custom properties left alone: the woven tibeb and tilet borders keep their thread colours.
const KEEP_PROPS = /^--(tibeb|tilet)-/;

// The brand-green variable turns light in dark mode, so light text on it must turn dark.
const LIGHTENED_BACKGROUND = /var\(--green\b/i; // also var(--green, #314b3e)

// Explicit choices for the palette's core colours, so the main surfaces land
// on deliberate values rather than whatever the formula gives.
const FIXED = new Map(Object.entries({
  "#f8f7f2": "#141815", // paper
  "#faf9f4": "#171b18",
  "#fcfbf7": "#1b201c", // raised surface
  "#ffffff": "#1e231f",
  "#232722": "#e9eae3", // ink
  "#314b3e": "#9cc0a9", // brand green (buttons become light green with dark text)
  "#344b3e": "#9cc0a9",
  "#354c40": "#22352b", // announcement bar keeps a deep green
  "#dedfd7": "#323832", // lines
}));

// ---------- colour maths (sRGB <-> OKLab) ----------
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fromLinear = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

function rgbToOklab(r, g, b) {
  [r, g, b] = [r, g, b].map((v) => toLinear(v / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function oklabToRgb(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return rgb.map((v) => Math.round(Math.min(1, Math.max(0, fromLinear(v))) * 255));
}

const hex2 = (n) => n.toString(16).padStart(2, "0");

function parseColor(text) {
  let m = text.match(/^#([0-9a-f]{3,8})$/i);
  if (m) {
    let h = m[1].toLowerCase();
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join("");
    if (h.length !== 6 && h.length !== 8) return null;
    const n = (i) => parseInt(h.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
  }
  m = text.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/i);
  if (m) {
    const alpha = m[4] === undefined ? 1 : m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return { r: +m[1], g: +m[2], b: +m[3], a: alpha };
  }
  if (/^white$/i.test(text)) return { r: 255, g: 255, b: 255, a: 1 };
  if (/^black$/i.test(text)) return { r: 0, g: 0, b: 0, a: 1 };
  return null;
}

function formatColor({ r, g, b, a }) {
  if (a >= 1) return `#${hex2(r)}${hex2(g)}${hex2(b)}`;
  return `rgba(${r}, ${g}, ${b}, ${+a.toFixed(3)})`;
}

/** OKLab lightness 0..1 of a colour, or -1 if it isn't a literal colour. */
function lightness(text) {
  const c = parseColor(text);
  return c ? rgbToOklab(c.r, c.g, c.b)[0] : -1;
}

function darken(text, prop) {
  const c = parseColor(text);
  if (!c) return text;
  const opaqueHex = `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`;
  if (FIXED.has(opaqueHex)) return formatColor({ ...parseColor(FIXED.get(opaqueHex)), a: c.a });
  // Shadows stay shadows: deeper and a little stronger on a dark page.
  if (/shadow/.test(prop)) return formatColor({ r: 0, g: 0, b: 0, a: Math.min(0.6, c.a * 1.8) });
  const [L, A, B] = rgbToOklab(c.r, c.g, c.b);
  const chroma = Math.hypot(A, B);
  // Flip lightness: paper (~0.97) -> ~0.19, ink (~0.26) -> ~0.88. Saturated
  // mid-tones (accents) barely move, so the brand colours survive.
  let L2 = Math.min(0.96, Math.max(0.13, 1.13 - 0.97 * L));
  if (chroma > 0.07 && L > 0.4 && L < 0.75) L2 = Math.max(L2, Math.min(0.78, L + 0.06));
  const scale = L > 0.88 ? 0.8 : 1; // pale tints become quiet dark tints
  const [r, g, b] = oklabToRgb(L2, A * scale, B * scale);
  return formatColor({ r, g, b, a: c.a });
}

const COLOR_TOKEN = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|\bwhite\b|\bblack\b/g;
const COLOR_PROPS = /^(color|background|background-color|background-image|border|border-(top|right|bottom|left)(-color)?|border-color|outline|outline-color|box-shadow|text-shadow|fill|stroke|caret-color|accent-color|text-decoration-color|column-rule|--.*)$/;

// ---------- build ----------
const dark = postcss.parse("");
const scope = (selector) =>
  postcss.list.comma(selector).map((part) => {
    const s = part.trim();
    if (s === ":root" || s === "html") return 'html[data-theme="dark"]';
    if (s.startsWith("html")) return `html[data-theme="dark"]${s.slice(4)}`;
    if (s.startsWith(":root")) return `html[data-theme="dark"]${s.slice(5)}`;
    return `html[data-theme="dark"] ${s}`;
  }).join(",\n");

function inKeyframesOrPrint(node) {
  for (let p = node.parent; p; p = p.parent) {
    if (p.type === "atrule" && (/keyframes$/.test(p.name) || (p.name === "media" && /\bprint\b/.test(p.params)))) return true;
  }
  return false;
}

let rules = 0;
postcss.parse(source).walkRules((rule) => {
  if (inKeyframesOrPrint(rule)) return;
  if (KEEP.some((k) => rule.selector.includes(k))) return;
  const decls = [];
  const background = rule.nodes.filter((d) => d.type === "decl" && /^background/.test(d.prop)).map((d) => d.value).join(" ");
  const textDecl = rule.nodes.find((d) => d.type === "decl" && d.prop === "color");
  // Light text means the rule draws on something dark or colourful (badges,
  // bars, text over photos): that already works on a dark page, so keep the
  // text and any dark background behind it.
  const lightText = Boolean(textDecl && lightness(textDecl.value.trim()) > 0.75);
  rule.each((decl) => {
    if (decl.type !== "decl" || !COLOR_PROPS.test(decl.prop)) return;
    if (KEEP_VALUES.some((v) => decl.value.toLowerCase().includes(v))) return;
    if (KEEP_PROPS.test(decl.prop)) return;
    if (decl === textDecl && lightText) {
      if (LIGHTENED_BACKGROUND.test(background)) decls.push(postcss.decl({ prop: "color", value: "#141815", important: decl.important }));
      return;
    }
    if (!COLOR_TOKEN.test(decl.value)) return;
    COLOR_TOKEN.lastIndex = 0;
    const value = decl.value.replace(COLOR_TOKEN, (token) =>
      lightText && /^background|^border/.test(decl.prop) && lightness(token) < 0.6 ? token : darken(token, decl.prop));
    if (value !== decl.value) decls.push(postcss.decl({ prop: decl.prop, value, important: decl.important }));
  });
  if (!decls.length) return;
  const copy = postcss.rule({ selector: scope(rule.selector) });
  decls.forEach((d) => copy.append(d));
  // Keep the copy inside the same @media/@supports as the original.
  let target = copy;
  for (let p = rule.parent; p && p.type === "atrule"; p = p.parent) {
    target = postcss.atRule({ name: p.name, params: p.params }).append(target);
  }
  dark.append(target);
  rules += 1;
});

const header = `/* GENERATED by scripts/build-dark-theme.mjs from globals.css. Don't edit by hand:
   change globals.css (or the script's KEEP/FIXED lists) and run the script again. */

html[data-theme="dark"] { color-scheme: dark; }
html[data-theme="dark"] img:not([src$=".svg"]) { filter: brightness(.92); }
`;
writeFileSync(`${root}app/theme-dark.css`, header + "\n" + dark.toString() + "\n");
console.log(`theme-dark.css: ${rules} rules`);
