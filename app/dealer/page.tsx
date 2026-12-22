import type { Metadata } from "next";
import DealerView from "./DealerView";
import { getTranslator } from "../lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslator();
  return { title: `${t("Earn as a dealer")} · Mesob` };
}

export default function DealerPage() {
  return <DealerView />;
}
