import type { Metadata } from "next";
import SellerView from "./SellerView";
import { ensureSchema } from "../../lib/server/db";
import { loadSeller } from "../../lib/server/sellers";
import { isUuid } from "../../lib/services";

type Props = { params: Promise<{ id: string }> };

/** The seller's name, picture and description, also shown when the link is shared. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  try {
    await ensureSchema();
    const seller = isUuid(id) ? await loadSeller(id) : null;
    if (!seller) return {};
    const picture = [seller.cover, seller.photo].find((address) => address?.startsWith("https://"));
    const title = `${seller.name} · Mesob`;
    const description = seller.about.replace(/\s+/g, " ").slice(0, 160) || undefined;
    return { title, description, openGraph: { title, description, ...(picture ? { images: [picture] } : {}) } };
  } catch {
    return {}; // The page itself says what is wrong.
  }
}

export default async function SellerPage({ params }: Props) {
  return <SellerView id={(await params).id} />;
}
