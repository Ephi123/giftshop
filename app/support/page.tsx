import type { Metadata } from "next";
import SupportView from "./SupportView";
import { getTranslator } from "../lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslator();
  return { title: `${t("Help and support")} · Mesob` };
}

export default function SupportPage() {
  return <SupportView />;
}
