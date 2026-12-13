import type { Metadata } from "next";
import GiftScanner from "./GiftScanner";
import { getTranslator } from "../lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslator();
  return {
    title: t("Scan your gift · Mesbo"),
    description: t("Scan the QR code on your Mesbo gift, or type your message code, to open your private message."),
  };
}

export default async function ScanPage({ searchParams }: { searchParams: Promise<{ missing?: string }> }) {
  const { missing } = await searchParams;
  return <GiftScanner missingCode={typeof missing === "string" ? missing.slice(0, 20) : ""} />;
}
