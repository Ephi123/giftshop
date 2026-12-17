// Links people share on social media. The picture address gives the product's or service's photo
// as a JPEG every social network can show, so the link's preview carries it.

export type ShareKind = "product" | "service";

export const isShareKind = (value: string): value is ShareKind => value === "product" || value === "service";

const query = (color?: string) => (color ? `?color=${encodeURIComponent(color)}` : "");

/** The page that is shared; a product can be shared in one of its colours. */
export const sharePath = (kind: ShareKind, id: string, color?: string) => `/${kind === "product" ? "product" : "services"}/${id}${query(color)}`;

export const sharePicturePath = (kind: ShareKind, id: string, color?: string) => `/api/share-picture/${kind}/${id}${query(color)}`;

/** Where each network takes a link to post. Instagram and TikTok take none: there, people post the picture. */
export const shareTargets = [
  { name: "Telegram", link: (url: string, text: string) => `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}` },
  { name: "WhatsApp", link: (url: string, text: string) => `https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}` },
  { name: "Facebook", link: (url: string) => `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}` },
  { name: "X", link: (url: string, text: string) => `https://twitter.com/intent/tweet?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}` },
  { name: "LinkedIn", link: (url: string) => `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}` },
  { name: "Email", link: (url: string, text: string) => `mailto:?subject=${encodeURIComponent(text)}&body=${encodeURIComponent(`${text}\n${url}`)}` },
] as const;
