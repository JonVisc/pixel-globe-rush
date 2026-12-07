import { cache } from "react";
import { drawingBackend } from "@/lib/drawing-backend";
import { purchaseIdFromShareCode } from "@/lib/purchase-share";

export const loadPublicPurchase = cache(async (code: string) => {
  const id = purchaseIdFromShareCode(code);
  return id ? await drawingBackend()?.getSharedPurchase(id) : null;
});
