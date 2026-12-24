import type { Lang } from "./i18n";

// The footer under the shop pages, set in Admin → Footer: contact numbers, emails, locations,
// social and other links, each word in English and Amharic. Nothing saved: the built-in footer.

export type Bilingual = { en: string; am: string };
export type FooterPhone = { label: Bilingual; number: string };
export type FooterLocation = { name: Bilingual; address: Bilingual; hours: Bilingual; mapUrl: string };
export type FooterSocial = { kind: SocialKind; url: string };
export type FooterLink = { label: Bilingual; url: string };

export type FooterContent = {
  tagline: Bilingual;
  about: Bilingual;
  phones: FooterPhone[];
  emails: string[];
  locations: FooterLocation[];
  socials: FooterSocial[];
  links: FooterLink[];
  copyright: Bilingual;
};

export const socialKinds = ["telegram", "facebook", "instagram", "tiktok", "youtube", "x", "whatsapp", "linkedin", "website"] as const;
export type SocialKind = (typeof socialKinds)[number];
export const socialNames: Record<SocialKind, string> = {
  telegram: "Telegram", facebook: "Facebook", instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube",
  x: "X", whatsapp: "WhatsApp", linkedin: "LinkedIn", website: "Website",
};
export const socialIcons: Record<SocialKind, string> = {
  telegram: "✈", facebook: "f", instagram: "◎", tiktok: "♪", youtube: "▶", x: "𝕏", whatsapp: "✆", linkedin: "in", website: "⌂",
};

export const footerLimits = { phones: 8, emails: 4, locations: 8, socials: 9, links: 10, text: 120, about: 400, url: 500 } as const;

const blank = (): Bilingual => ({ en: "", am: "" });
export const emptyPhone = (): FooterPhone => ({ label: blank(), number: "" });
export const emptyLocation = (): FooterLocation => ({ name: blank(), address: blank(), hours: blank(), mapUrl: "" });
export const emptyLink = (): FooterLink => ({ label: blank(), url: "" });

export const defaultFooter: FooterContent = {
  tagline: { en: "Good things, thoughtfully gathered.", am: "" },
  about: blank(),
  phones: [],
  emails: [],
  locations: [],
  socials: [],
  links: [],
  copyright: { en: "Made for giving, with love", am: "" },
};

/** The words in the chosen language, or the English ones when no Amharic was given. */
export function pick(text: Bilingual, lang: Lang): string {
  return (lang === "am" && text.am.trim() ? text.am : text.en).trim();
}

/** A tel: link for a number typed with spaces or dashes. */
export function telHref(number: string): string {
  return `tel:${number.replace(/[^\d+]/g, "")}`;
}

/** A map link for a location: the one given, or a search for its address. */
export function mapHref(location: FooterLocation): string {
  if (location.mapUrl.trim()) return location.mapUrl.trim();
  return `https://www.openstreetmap.org/search?query=${encodeURIComponent(location.address.en || location.name.en)}`;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const httpUrl = (value: string) => /^https?:\/\/[^\s]+$/i.test(value);
const phonePattern = /^\+?[\d\s()-]{7,20}$/;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function bilingual(value: unknown, max: number, what: string): Bilingual | string {
  if (!isRecord(value)) return { en: "", am: "" };
  const en = typeof value.en === "string" ? value.en.trim() : "";
  const am = typeof value.am === "string" ? value.am.trim() : "";
  if (en.length > max || am.length > max) return `${what} is too long (at most ${max} characters).`;
  return { en, am };
}

function list(value: unknown, max: number, what: string): unknown[] | string {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return `${what} must be a list.`;
  if (value.length > max) return `Add at most ${max} ${what.toLowerCase()}.`;
  return value;
}

/** Checks what Admin sends; returns the cleaned footer or what's wrong. Empty rows are dropped. */
export function checkFooter(input: unknown): FooterContent | { error: string } {
  if (!isRecord(input)) return { error: "The footer isn't valid." };
  const fail = (error: string) => ({ error });
  const tagline = bilingual(input.tagline, footerLimits.text, "The tagline");
  const about = bilingual(input.about, footerLimits.about, "The short text about Mesob");
  const copyright = bilingual(input.copyright, footerLimits.text, "The copyright line");
  for (const item of [tagline, about, copyright]) if (typeof item === "string") return fail(item);

  const phonesIn = list(input.phones, footerLimits.phones, "Phone numbers");
  if (typeof phonesIn === "string") return fail(phonesIn);
  const phones: FooterPhone[] = [];
  for (const raw of phonesIn) {
    if (!isRecord(raw)) return fail("A phone number isn't valid.");
    const number = typeof raw.number === "string" ? raw.number.trim() : "";
    const label = bilingual(raw.label, 40, "A phone number's label");
    if (typeof label === "string") return fail(label);
    if (!number && !label.en && !label.am) continue;
    if (!phonePattern.test(number)) return fail(`“${number || label.en}” isn't a phone number. Use digits, spaces and + only, e.g. +251 911 234 567.`);
    phones.push({ label, number });
  }

  const emailsIn = list(input.emails, footerLimits.emails, "Emails");
  if (typeof emailsIn === "string") return fail(emailsIn);
  const emails: string[] = [];
  for (const raw of emailsIn) {
    const email = typeof raw === "string" ? raw.trim() : "";
    if (!email) continue;
    if (!emailPattern.test(email) || email.length > 120) return fail(`“${email}” isn't an email address.`);
    emails.push(email);
  }

  const locationsIn = list(input.locations, footerLimits.locations, "Locations");
  if (typeof locationsIn === "string") return fail(locationsIn);
  const locations: FooterLocation[] = [];
  for (const raw of locationsIn) {
    if (!isRecord(raw)) return fail("A location isn't valid.");
    const name = bilingual(raw.name, 80, "A location's name");
    const address = bilingual(raw.address, 200, "A location's address");
    const hours = bilingual(raw.hours, 80, "A location's opening hours");
    for (const item of [name, address, hours]) if (typeof item === "string") return fail(item);
    const n = name as Bilingual, a = address as Bilingual, h = hours as Bilingual;
    const mapUrl = typeof raw.mapUrl === "string" ? raw.mapUrl.trim() : "";
    if (!n.en && !n.am && !a.en && !a.am && !mapUrl) continue;
    if (!n.en && !a.en) return fail("Give each location a name or an address in English.");
    if (mapUrl && (!httpUrl(mapUrl) || mapUrl.length > footerLimits.url)) return fail(`The map link for “${n.en || a.en}” must start with https://.`);
    locations.push({ name: n, address: a, hours: h, mapUrl });
  }

  const socialsIn = list(input.socials, footerLimits.socials, "Social links");
  if (typeof socialsIn === "string") return fail(socialsIn);
  const socials: FooterSocial[] = [];
  for (const raw of socialsIn) {
    if (!isRecord(raw)) return fail("A social link isn't valid.");
    const url = typeof raw.url === "string" ? raw.url.trim() : "";
    if (!url) continue;
    if (!socialKinds.includes(raw.kind as SocialKind)) return fail("Choose which site each social link is for.");
    if (!httpUrl(url) || url.length > footerLimits.url) return fail(`The ${socialNames[raw.kind as SocialKind]} link must start with https://.`);
    socials.push({ kind: raw.kind as SocialKind, url });
  }

  const linksIn = list(input.links, footerLimits.links, "Links");
  if (typeof linksIn === "string") return fail(linksIn);
  const links: FooterLink[] = [];
  for (const raw of linksIn) {
    if (!isRecord(raw)) return fail("A link isn't valid.");
    const label = bilingual(raw.label, 60, "A link's name");
    if (typeof label === "string") return fail(label);
    const url = typeof raw.url === "string" ? raw.url.trim() : "";
    if (!url && !label.en && !label.am) continue;
    if (!label.en) return fail("Give each link a name in English.");
    // A page of the shop (/support) or another site.
    if (!(/^\/[^\s]*$/.test(url) || httpUrl(url)) || url.length > footerLimits.url) return fail(`The link “${label.en}” must start with / (a page of the shop) or https://.`);
    links.push({ label, url });
  }

  return { tagline: tagline as Bilingual, about: about as Bilingual, phones, emails, locations, socials, links, copyright: copyright as Bilingual };
}
