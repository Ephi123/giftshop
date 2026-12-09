import type { Metadata } from "next";
import PaymentResult from "./PaymentResult";

export const metadata: Metadata = { title: "Payment · Mesbo" };

export default async function CheckoutCompletePage({ searchParams }: { searchParams: Promise<{ order?: string }> }) {
  const { order } = await searchParams;
  return <PaymentResult orderId={typeof order === "string" ? order : ""} />;
}
