import type { NextRequest } from "next/server";
import { loadPublicPurchase } from "@/lib/public-purchase";
import { socialImage } from "@/lib/social-image";

export async function GET(_request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const purchase = await loadPublicPurchase((await params).code);
  if (!purchase) return new Response(null, { status: 404 });
  return socialImage(purchase);
}
