import type { CSSProperties } from "react";
import type { HolidayKey } from "./holidays";

// The looks the admin can choose for the holiday sale (Admin → Holiday sale). Each has its
// own woven border and colours: the .sale-template-* rules in globals.css. The email uses
// the plain colours and signs below, because mail apps don't show drawn patterns.
// "custom" is the admin's own: a border pattern and three colours, worked out further down.

export const saleTemplateKeys = ["tilet", "genna", "flowers", "timket", "moon", "valentine", "custom"] as const;
export type SaleTemplate = (typeof saleTemplateKeys)[number];

export const isSaleTemplate = (value: unknown): value is SaleTemplate => saleTemplateKeys.includes(value as SaleTemplate);

type MailLook = {
  cloth: string; ink: string; wish: string; button: string; buttonInk: string;
  /** The band: three stripes around a row of signs on the ground colour. */
  stripes: [string, string, string]; ground: string; signs: [sign: string, color: string][];
};
type Look = { name: string; about: string; mail: MailLook };

export const saleTemplates: Record<Exclude<SaleTemplate, "custom">, Look> = {
  tilet: {
    name: "Tilet", about: "Any holiday",
    mail: {
      cloth: "#fdf8ec", ink: "#2c3a31", wish: "#9c2f26", button: "#354c40", buttonInk: "#ffffff",
      stripes: ["#1f6b43", "#e2a529", "#b8352b"], ground: "#fdf8ec", signs: [["◆", "#b8352b"], ["✚", "#1f6b43"], ["◆", "#e2a529"]],
    },
  },
  genna: {
    name: "Genna night", about: "Christmas",
    mail: {
      cloth: "#17402e", ink: "#f3ecd9", wish: "#f2cd74", button: "#f6eed9", buttonInk: "#17402e",
      stripes: ["#e2a529", "#fdf3dc", "#e2a529"], ground: "#9e2a23", signs: [["▲", "#fdf3dc"], ["★", "#f2cd74"]],
    },
  },
  flowers: {
    name: "Adey Abeba", about: "New Year, Meskel",
    mail: {
      cloth: "#fff6d3", ink: "#3b3f20", wish: "#2d6a35", button: "#2d6a35", buttonInk: "#ffffff",
      stripes: ["#f0bd27", "#fff6d3", "#f0bd27"], ground: "#2d6a35", signs: [["✿", "#f8cf3c"], ["•", "#a9d08b"]],
    },
  },
  timket: {
    name: "Timket blue", about: "Timket, Easter",
    mail: {
      cloth: "#f3f8fd", ink: "#23364d", wish: "#1c4f92", button: "#1c4f92", buttonInk: "#ffffff",
      stripes: ["#1c4f92", "#e2a529", "#1c4f92"], ground: "#ffffff", signs: [["✚", "#1c4f92"], ["◆", "#e2a529"]],
    },
  },
  moon: {
    name: "Moon and stars", about: "Eid",
    mail: {
      cloth: "#12343c", ink: "#e6efe9", wish: "#f0cf7c", button: "#f0cf7c", buttonInk: "#12343c",
      stripes: ["#e2b34a", "#12343c", "#e2b34a"], ground: "#0b2329", signs: [["☾", "#f0cf7c"], ["★", "#e6efe9"]],
    },
  },
  valentine: {
    name: "Valentine", about: "Valentine's Day",
    mail: {
      cloth: "#fdeef1", ink: "#4c2a33", wish: "#a8294a", button: "#a8294a", buttonInk: "#ffffff",
      stripes: ["#e79aab", "#fdeef1", "#e79aab"], ground: "#a8294a", signs: [["♥", "#fdeef1"], ["•", "#f3b3c0"]],
    },
  },
};

/** The look suggested when the admin picks a holiday. */
export const holidayTemplates: Record<HolidayKey, SaleTemplate> = {
  enkutatash: "flowers", meskel: "flowers", genna: "genna", timket: "timket", valentine: "valentine",
  adwa: "tilet", fasika: "timket", "eid-al-fitr": "moon", "eid-al-adha": "moon",
};

// ---------- The admin's own template ----------

// Two figures for each border, drawn in threads: a is the light colour, b the second one.
const borders = {
  diamonds: { name: "Diamonds", sign: "◆", art: [".....a...../....aaa..../...aabaa.../..aab.baa../.aab.a.baa./aab.aaa.baa/.aab.a.baa./..aab.baa../...aabaa.../....aaa..../.....a.....", "..b../..b../bbabb/..b../..b.."] },
  hearts: { name: "Hearts", sign: "♥", art: [".aa...aa./aaaa.aaaa/aaaaaaaaa/aaaaaaaaa/.aaaaaaa./..aaaaa../...aaa.../....a....", ".b.b./bbbbb/bbbbb/.bbb./..b.."] },
  flowers: { name: "Flowers", sign: "✿", art: ["....a..../.aa.a.aa./.aaaaaaa./..aabaa../aaabbbaaa/..aabaa../.aaaaaaa./.aa.a.aa./....a....", "..b../.bbb./..a../.bbb./..b.."] },
  stars: { name: "Stars", sign: "★", art: [".....a...../.....a...../..a.aaa.a../...aabaa.../..aabbbaa../aaabbbbbaaa/..aabbbaa../...aabaa.../..a.aaa.a../.....a...../.....a.....", "..b../..b../bbbbb/..b../..b.."] },
  crosses: { name: "Crosses", sign: "✚", art: ["....aaa..../.....a...../..aa.a.aa../..a.aaa.a../a..aa.aa..a/aaaa.b.aaaa/a..aa.aa..a/..a.aaa.a../..aa.a.aa../.....a...../....aaa....", "..b../.b.b./b.a.b/.b.b./..b.."] },
  trees: { name: "Trees", sign: "▲", art: [".....b...../.....a...../....aaa..../...aaaaa.../....aaa..../...aaaaa.../..aaaaaaa../...aaaaa.../..aaaaaaa../.aaaaaaaaa./.....b.....", "...b.../.b.b.b./..bbb../bbbbbbb/..bbb../.b.b.b./...b..."] },
} as const;
export type SaleBorder = keyof typeof borders;
export const saleBorders = (Object.keys(borders) as SaleBorder[]).map((key) => ({ key, name: borders[key].name }));

export type CustomLook = {
  border: SaleBorder;
  /** The cloth behind the words, the main colour (border, wish and button) and the second thread. */
  cloth: string;
  main: string;
  second: string;
};

export const defaultCustomLook: CustomLook = { border: "stars", cloth: "#f8f0e3", main: "#6a2c5e", second: "#e2a529" };

const isColor = (value: unknown): value is string => typeof value === "string" && /^#[0-9a-f]{6}$/.test(value);

/** The look with only its own fields, or null when it isn't valid. Its colours go into styles and emails. */
export function readCustomLook(value: unknown): CustomLook | null {
  if (typeof value !== "object" || value === null) return null;
  const { border, cloth, main, second } = value as Record<string, unknown>;
  if (typeof border !== "string" || !Object.hasOwn(borders, border)) return null;
  return isColor(cloth) && isColor(main) && isColor(second) ? { border: border as SaleBorder, cloth, main, second } : null;
}

const channels = (color: string) => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));

function brightness(color: string) {
  const [r, g, b] = channels(color).map((value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(one: string, other: string) {
  const [low, high] = [brightness(one), brightness(other)].sort((a, b) => a - b);
  return (high + 0.05) / (low + 0.05);
}

/** The colour, made lighter or darker only as far as needed to be easy to read on the background. */
function readable(color: string, background: string, least = 4.5) {
  const end = contrast("#ffffff", background) > contrast("#000000", background) ? 255 : 0;
  const from = channels(color);
  for (let step = 0; step < 20; step += 1) {
    const mixed = `#${from.map((value) => Math.round(value + ((end - value) * step) / 20).toString(16).padStart(2, "0")).join("")}`;
    if (contrast(mixed, background) >= least) return mixed;
  }
  return end ? "#ffffff" : "#000000";
}

function customColors({ cloth, main, second }: CustomLook) {
  const button = readable(main, cloth);
  return {
    ink: readable("#2f3a31", cloth, 7), wish: button, button, buttonInk: readable(cloth, button),
    light: readable(cloth, main, 3), thread: readable(second, main, 2),
  };
}

/** One repeat of the border, 24 x 19 threads like the ones in globals.css. */
function weave(look: CustomLook): string {
  const { light, thread } = customColors(look);
  const rows = Array.from({ length: 19 }, (_, y) => Array.from({ length: 24 }, (_, x): string => {
    const edge = Math.min(y, 18 - y);
    return edge === 0 || edge === 2 ? "b" : edge === 1 ? "a" : edge === 3 && x % 4 < 2 ? "b" : ".";
  }));
  borders[look.border].art.forEach((figure, index) => {
    const lines = figure.split("/");
    lines.forEach((line, y) => Array.from(line).forEach((thread, x) => {
      if (thread !== ".") rows[9 - (lines.length >> 1) + y][((index ? 0 : 12) - (line.length >> 1) + x + 24) % 24] = thread;
    }));
  });
  const path = (kind: string) => rows.flatMap((row, y) => row.map((thread, x) => (thread === kind ? `M${x} ${y}h1v1h-1z` : ""))).join("");
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 19' shape-rendering='crispEdges'><path fill='${look.main}' d='M0 0h24v19H0z'/><path fill='${light}' d='${path("a")}'/><path fill='${thread}' d='${path("b")}'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/** Class and style that give an element, and the sale inside it, the chosen look. */
export function saleLook({ template, custom }: { template: SaleTemplate; custom: CustomLook }): { className: string; style?: CSSProperties } {
  const className = `sale-template-${template}`;
  if (template !== "custom") return { className };
  const { ink, wish, button, buttonInk } = customColors(custom);
  return {
    className,
    style: {
      "--tilet": weave(custom), "--tilet-gold": custom.second, "--tilet-cloth": custom.cloth, "--tilet-ink": ink, "--tilet-wish": wish,
      "--tilet-button": button, "--tilet-button-ink": buttonInk, "--tilet-tag": button, "--tilet-tag-ink": buttonInk,
    } as CSSProperties,
  };
}

export function saleMailLook({ template, custom }: { template: SaleTemplate; custom: CustomLook }): MailLook {
  if (template !== "custom") return saleTemplates[template].mail;
  const { light, thread, ...colors } = customColors(custom);
  return { ...colors, cloth: custom.cloth, stripes: [thread, light, thread], ground: custom.main, signs: [[borders[custom.border].sign, light], ["•", thread]] };
}
