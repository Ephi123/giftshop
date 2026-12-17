import type { Metadata } from "next";
import ProductView from "./ProductView";
import { shareMetadata } from "../../lib/server/sharing";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ color?: string | string[] }> };

/** The product's name, price and picture (in the colour shared), shown when its link is posted. */
export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { color } = await searchParams;
  return shareMetadata("product", (await params).id, typeof color === "string" ? color : undefined);
}

export default function ProductPage() {
  return <ProductView />;
}
