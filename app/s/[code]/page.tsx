import { notFound } from "next/navigation";
import GlobeWorkspace from "@/components/GlobeWorkspace";
import { drawingBackend } from "@/lib/drawing-backend";
import { purchaseIdFromShareCode } from "@/lib/purchase-share";

export const dynamic = "force-dynamic";

export default async function SharedPurchase({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const id = purchaseIdFromShareCode(code);
  if (!id) notFound();
  const pixels = await drawingBackend()?.getSharedPurchase(id);
  if (!pixels?.length) notFound();
  return <GlobeWorkspace key={code} sharedPixels={pixels} />;
}
