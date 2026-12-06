import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import GlobeWorkspace from "@/components/GlobeWorkspace";
import { drawingBackend } from "@/lib/drawing-backend";
import { purchasePreview } from "@/lib/purchase-preview";
import { purchaseIdFromShareCode } from "@/lib/purchase-share";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ code: string }> };

const loadPurchase = cache(async (code: string) => {
  const id = purchaseIdFromShareCode(code);
  return id ? await drawingBackend()?.getSharedPurchase(id) : null;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const purchase = await loadPurchase((await params).code);
  if (!purchase) return {};
  const { title, description } = purchasePreview(purchase);
  return {
    title,
    description,
    openGraph: { type: "website", siteName: "Pixel Globe Rush", title, description },
    twitter: { card: "summary", title, description }
  };
}

export default async function SharedPurchase({ params }: Props) {
  const { code } = await params;
  const purchase = await loadPurchase(code);
  if (!purchase) notFound();
  return <GlobeWorkspace key={code} sharedPixels={purchase.pixels} />;
}
