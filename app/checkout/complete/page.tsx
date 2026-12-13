import type { Metadata } from "next";
import PaymentResult from "./PaymentResult";
import { getTranslator } from "../../lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslator();
  return { title: t("Payment · Mesbo") };
}

export default async function CheckoutCompletePage({ searchParams }: { searchParams: Promise<{ order?: string }> }) {
  const { order } = await searchParams;
  return <PaymentResult orderId={typeof order === "string" ? order : ""} />;
}
