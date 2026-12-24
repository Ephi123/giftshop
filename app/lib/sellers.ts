// A shop's or a service business's own public page: its picture, background, description and
// everything it sells. The address uses the page's own id; account ids stay private.

import type { ShopPackage } from "./packages";
import type { Service } from "./services";
import type { Product } from "./shop";

export type SellerKind = "shop" | "service";

/** What the owner chooses for their page. */
export type SellerPage = { about: string; photo: string | null; cover: string | null };

export type Seller = SellerPage & {
  id: string;
  /** Their @username (without the @), like on Instagram. */
  username: string | null;
  kind: SellerKind;
  name: string;
  /** The shop's category, or the kind of service. */
  type: string;
  /** How many products or services customers can buy now. */
  items: number;
  rating: { average: number; count: number } | null;
};

export type SellerSale = { name: string; nameAm: string; percent: number; endsOn: string };

export type SellerDetails = Seller & { products: Product[]; packages: ShopPackage[]; services: Service[]; /** Their own sale, while it is on. */ sale: SellerSale | null };

export const sellerLimits = { about: 600 } as const;

/** A seller's page: the short /@username address when it is known. */
export const sellerLink = (id: string, username?: string | null) => (username ? `/@${username}` : `/sellers/${id}`);

// A new photo (JPEG data), or one already saved in cloud storage (the server checks it is ours).
const isPicture = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 700_000
  && (/^data:image\/jpeg;base64,[a-z0-9+/]+=*$/i.test(value) || /^https:\/\/[^\s"'<>]+$/i.test(value));

/** Checks what an owner sends for their page. */
export function checkSellerPage(value: unknown): { page: SellerPage; username?: string } | { error: string } {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const about = typeof raw.about === "string" ? raw.about.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim() : "";
  if (about.length > sellerLimits.about) return { error: "Keep the description under 600 characters." };
  const picture = (field: unknown) => (field === null || field === undefined || field === "" ? null : isPicture(field) ? field : undefined);
  const photo = picture(raw.photo), cover = picture(raw.cover);
  if (photo === undefined || cover === undefined) return { error: "One of the photos can't be used. Add it again." };
  // The username is optional: only sent when the owner changes it.
  const username = typeof raw.username === "string" ? raw.username : undefined;
  return { page: { about, photo, cover }, ...(username !== undefined ? { username } : {}) };
}
