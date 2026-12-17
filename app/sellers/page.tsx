import type { Metadata } from "next";
import SellersBrowser from "./SellersBrowser";
import { getTranslator } from "../lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslator();
  return { title: `${t("Shops and services")} · Mesob` };
}

export default function SellersPage() {
  return <SellersBrowser />;
}
