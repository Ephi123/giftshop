import type { Metadata } from "next";
import { notFound } from "next/navigation";
import SellerView from "../sellers/[id]/SellerView";
import { generateMetadata as sellerMetadata } from "../sellers/[id]/page";
import { looksLikeUsername, normalizeUsername } from "../lib/usernames";

// The short address of a shop's or service's page, like on Instagram: /@abebe.crafts.
// Every other unknown address at the top of the site is "not found", as before.

type Props = { params: Promise<{ handle: string }> };

function usernameOf(handle: string): string | null {
  let text = handle;
  try { text = decodeURIComponent(handle); } catch { return null; }
  if (!text.startsWith("@")) return null;
  const username = normalizeUsername(text);
  return looksLikeUsername(username) ? username : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const username = usernameOf((await params).handle);
  return username ? sellerMetadata({ params: Promise.resolve({ id: username }) }) : {};
}

export default async function SellerByUsername({ params }: Props) {
  const username = usernameOf((await params).handle);
  if (!username) notFound();
  return <SellerView id={username} />;
}
