import type { Metadata } from "next";
import { notFound } from "next/navigation";
import GlobeWorkspace from "@/components/GlobeWorkspace";
import { purchasePreview } from "@/lib/purchase-preview";
import { loadPublicPurchase } from "@/lib/public-purchase";
import { pageMetadata } from "@/lib/site-metadata";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ code: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { code } = await params;
  const purchase = await loadPublicPurchase(code);
  if (!purchase) return {};
  const { title, description } = purchasePreview(purchase);
  return pageMetadata({
    path: `/s/${code}`,
    title,
    description,
    imagePath: `/s/${code}/image`,
    imageAlt: "Map of the purchased pixels on Pixel Globe Rush"
  });
}

export default async function SharedPurchase({ params }: Props) {
  const { code } = await params;
  const purchase = await loadPublicPurchase(code);
  if (!purchase) notFound();
  return <GlobeWorkspace key={code} sharedPixels={purchase.pixels} />;
}
