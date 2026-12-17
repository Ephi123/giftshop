import type { Metadata } from "next";
import ServiceView from "./ServiceView";
import { shareMetadata } from "../../lib/server/sharing";

/** The service's name, price and picture, shown when its link is posted. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  return shareMetadata("service", (await params).id);
}

export default function ServicePage() {
  return <ServiceView />;
}
