import type { Lang, Translate, TranslateVars } from "./i18n";
import { homeTextKeys } from "./homeTexts";

// A look for the home page, for an event: any of its fixed words (English and Amharic), its pictures
// and its colours, chosen in Admin → Home page. Anything not set keeps the built-in look.

export type Bilingual = { en: string; am: string };

export const homeImageSlots = [
  { id: "story", label: "“Some things are better heard” picture", hint: "A tall photo (about 4 × 5). The QR card and stamp are drawn on top.",
    fallback: "https://images.unsplash.com/photo-1523693916903-027d144a2b7d?auto=format&fit=crop&w=1200&q=85" },
  { id: "hero", label: "Opening picture (when no best sellers are shown)", hint: "Shown at the top until best sellers fill it.",
    fallback: "https://images.unsplash.com/photo-1513201099705-a9746e1e201f?auto=format&fit=crop&w=1500&q=90" },
] as const;
export type HomeImageSlot = (typeof homeImageSlots)[number]["id"];

// Colours: the whole page, then each section's background and text.
export const homeColorGroups = [
  { label: "Whole page", slots: [
    { id: "pageBg", label: "Background" },
    { id: "text", label: "Text" },
    { id: "headings", label: "Titles" },
    { id: "muted", label: "Small grey text" },
    { id: "accent", label: "Main colour (buttons, links)" },
    { id: "buttonText", label: "Button text" },
    { id: "cardBg", label: "Cards' background" },
    { id: "lines", label: "Lines and borders" },
  ] },
  ...([
    ["header", "Menu bar"], ["top", "Top strip"], ["hero", "Opening section"], ["promises", "Three promises"], ["shop", "Shop"],
    ["packages", "Packages"], ["services", "Services"], ["shops", "Shops and services"], ["feelings", "Words"],
    ["songs", "Songs"], ["story", "Better heard"], ["footer", "Footer"],
  ] as const).map(([id, label]) => ({ label, slots: [{ id: `${id}Bg`, label: "Background" }, { id: `${id}Text`, label: "Text" }] })),
];
export const homeColorSlots = homeColorGroups.flatMap((group) => group.slots.map((slot) => slot.id));

export type HomeLook = {
  /** Fixed English text → the words to show instead. */
  texts: Record<string, Bilingual>;
  images: Partial<Record<HomeImageSlot, { url: string; alt: Bilingual }>>;
  /** Colour slot → "#rrggbb". */
  colors: Record<string, string>;
  /** Colours also in dark mode (otherwise dark mode keeps its own). */
  darkToo: boolean;
};

export const emptyLook = (): HomeLook => ({ texts: {}, images: {}, colors: {}, darkToo: false });
export const lookLimits = { name: 60, text: 800, alt: 140, looks: 30 };

const clean = (value: unknown, max: number) => typeof value === "string" ? value.replace(/[ \t]+/g, " ").trim().slice(0, max) : "";
const pair = (value: unknown, max: number): Bilingual => {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  return { en: clean(raw.en, max), am: clean(raw.am, max) };
};
const isColor = (value: unknown): value is string => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
/** New JPEG data from the admin's device, or an https address (the server checks it is ours). */
export const isLookImage = (value: unknown): value is string => typeof value === "string" && value.length <= 1_200_000
  && (/^data:image\/jpeg;base64,[a-z0-9+/]+=*$/i.test(value) || /^https:\/\/[^\s"'<>()]+$/i.test(value));

/** A look as sent by an admin, tidied: only known words, pictures and colours. */
export function checkLook(value: unknown): { look: HomeLook } | { error: string } {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const look = emptyLook();
  const texts = (typeof raw.texts === "object" && raw.texts !== null ? raw.texts : {}) as Record<string, unknown>;
  for (const [key, sent] of Object.entries(texts)) {
    if (!homeTextKeys.has(key)) continue;
    const words = pair(sent, lookLimits.text);
    if (words.en || words.am) look.texts[key] = words;
  }
  const images = (typeof raw.images === "object" && raw.images !== null ? raw.images : {}) as Record<string, unknown>;
  for (const slot of homeImageSlots) {
    const sent = images[slot.id] as { url?: unknown; alt?: unknown } | undefined;
    if (!sent?.url) continue;
    if (!isLookImage(sent.url)) return { error: "One of the pictures can't be used. Choose it again." };
    look.images[slot.id] = { url: sent.url, alt: pair(sent.alt, lookLimits.alt) };
  }
  const colors = (typeof raw.colors === "object" && raw.colors !== null ? raw.colors : {}) as Record<string, unknown>;
  for (const slot of homeColorSlots) if (isColor(colors[slot])) look.colors[slot] = (colors[slot] as string).toLowerCase();
  look.darkToo = raw.darkToo === true;
  return { look };
}

const fill = (template: string, vars?: TranslateVars) =>
  vars ? template.replace(/\{(\w+)\}/g, (match: string, key: string) => (key in vars ? String(vars[key]) : match)) : template;

/** The translate function with the look's words: theirs in this language (else their English), or the usual text. */
export function lookTranslator(t: Translate, texts: HomeLook["texts"] | undefined, lang: Lang): Translate {
  if (!texts || Object.keys(texts).length === 0) return t;
  return (text, vars) => {
    const chosen = texts[text];
    if (!chosen) return t(text, vars);
    const words = (lang === "am" && chosen.am) || chosen.en;
    return words ? fill(words, vars) : t(text, vars);
  };
}

// Where each colour goes. Built-in colours stay where a look sets none.
const sectionSelectors: Record<string, string> = {
  header: "main.home-page .nav-shell", top: "main.home-page .announcement", hero: "main.home-page .hero",
  promises: "main.home-page .promise-strip", shop: "main.home-page #shop", packages: "main.home-page #packages",
  services: "main.home-page #services", shops: "main.home-page #sellers", feelings: "main.home-page #feelings",
  songs: "main.home-page #songs", story: "main.home-page #story", footer: "main.home-page .site-footer",
};

/** The look's colours as CSS (colours are checked: #rrggbb only). */
export function lookCss(look: HomeLook | null): string {
  if (!look) return "";
  const c = look.colors;
  const scope = look.darkToo ? "" : 'html:not([data-theme="dark"]) ';
  const rules: string[] = [];
  const rule = (selector: string, body: string) => rules.push(selector.split(",").map((part) => scope + part.trim()).join(", ") + ` { ${body} }`);
  if (c.pageBg) { rule("body:has(main.home-page), main.home-page", `background: ${c.pageBg} !important;`); rule("main.home-page", `--paper: ${c.pageBg};`); }
  if (c.text) rule("main.home-page", `color: ${c.text}; --ink: ${c.text};`);
  if (c.headings) rule("main.home-page h1, main.home-page h2, main.home-page h3", `color: ${c.headings} !important;`);
  if (c.muted) { rule("main.home-page", `--muted: ${c.muted};`); rule("main.home-page .eyebrow, main.home-page .hero-description", `color: ${c.muted} !important;`); }
  if (c.accent) {
    rule("main.home-page", `--green: ${c.accent};`);
    rule("main.home-page .button-dark", `background: ${c.accent} !important; border-color: ${c.accent} !important;`);
    rule("main.home-page h1 em, main.home-page h2 em, main.home-page .text-button", `color: ${c.accent} !important;`);
  }
  if (c.buttonText) rule("main.home-page .button-dark", `color: ${c.buttonText} !important;`);
  if (c.cardBg) rule("main.home-page .product-card, main.home-page .package-card, main.home-page .seller-card, main.home-page .feeling-card, main.home-page .music-card", `background: ${c.cardBg} !important;`);
  if (c.lines) rule("main.home-page", `--line: ${c.lines};`);
  for (const [id, selector] of Object.entries(sectionSelectors)) {
    if (c[`${id}Bg`]) rule(selector, `background: ${c[`${id}Bg`]} !important;`);
    const text = c[`${id}Text`];
    if (text) rule(`${selector}, ${selector} h1, ${selector} h2, ${selector} h3, ${selector} .eyebrow, ${selector} p, ${selector} a:not(.button)`, `color: ${text} !important;`);
  }
  return rules.join("\n");
}

/** What the preview frame is sent by Admin → Home page. */
export type LookPreviewMessage = { type: "mesob-home-look"; look: HomeLook };
