import { am, amLabels, amPatterns } from "./am";

export type Lang = "en" | "am";
export const LANG_COOKIE = "mesbo-lang";
export const THEME_STORAGE_KEY = "mesbo-theme";

export function isLang(value: unknown): value is Lang {
  return value === "en" || value === "am";
}

export type TranslateVars = Record<string, string | number>;
export type Translate = (text: string, vars?: TranslateVars) => string;

/** Marks English text that is translated later with t(variable), so check-translations finds it. */
export const tKey = (text: string) => text;

const fill = (template: string, vars: TranslateVars) =>
  template.replace(/\{(\w+)\}/g, (match: string, key: string) => (key in vars ? String(vars[key]) : match));

/** Messages built from a template elsewhere ("Enter the {label}.", server notifications). */
function translatePattern(text: string): string | undefined {
  for (const [pattern, template] of amPatterns) {
    const match = text.match(pattern);
    if (!match) continue;
    return template.replace(/\{(\d)\}/g, (_: string, index: string) => {
      const value = match[Number(index)] ?? "";
      return amLabels[value] ?? am[value] ?? value;
    });
  }
  return undefined;
}

/**
 * The English text is the key: t("Shop") gives "ሱቅ" in Amharic and "Shop" in
 * English. Text that has no translation yet (including server messages not in
 * the dictionary) falls back to English. {name} placeholders are filled from vars.
 */
export function translator(lang: Lang): Translate {
  return (text, vars) => {
    const template = lang === "am" ? am[text] ?? translatePattern(text) ?? text : text;
    return vars ? fill(template, vars) : template;
  };
}

/** Runs before the page paints so dark mode never flashes light. */
export const themeBootScript = `(function(){try{var t=localStorage.getItem("${THEME_STORAGE_KEY}");if(t!=="light"&&t!=="dark"){t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}document.documentElement.dataset.theme=t}catch(e){}})()`;
