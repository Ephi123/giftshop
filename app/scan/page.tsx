import type { Metadata } from "next";
import GiftScanner from "./GiftScanner";

export const metadata: Metadata = {
  title: "Scan your gift · Mesbo",
  description: "Scan the QR code on your Mesbo gift, or type your message code, to open your private message.",
};

export default async function ScanPage({ searchParams }: { searchParams: Promise<{ missing?: string }> }) {
  const { missing } = await searchParams;
  return <GiftScanner missingCode={typeof missing === "string" ? missing.slice(0, 20) : ""} />;
}
