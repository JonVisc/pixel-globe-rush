import type { PixelEntry } from "@/lib/drawing";
import type { PixelContent } from "@/lib/pixel-content";

export type SharedPurchase = { pixels: PixelEntry[]; content: PixelContent | null };

const CODE = /^[A-Za-z0-9_-]{21}[AQgw]$/;

export function purchaseShareCode(id: string) {
  const hex = id.replaceAll("-", "");
  const bytes = hex.match(/../g) ?? [];
  return btoa(String.fromCharCode(...bytes.map((byte) => parseInt(byte, 16))))
    .replaceAll("+", "-").replaceAll("/", "_").slice(0, 22);
}

export function purchaseIdFromShareCode(code: string) {
  if (!CODE.test(code)) return null;
  const hex = Array.from(atob(code.replaceAll("-", "+").replaceAll("_", "/")),
    (byte) => byte.charCodeAt(0).toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
