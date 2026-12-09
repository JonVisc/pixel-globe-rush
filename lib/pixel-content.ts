import { COLUMNS, ROWS } from "@/lib/pixel-grid";
import { MAX_DRAWING_PIXELS } from "@/lib/drawing";
import type { PixelOutline } from "@/lib/pixel-outline";

export const STATEMENT_LIMIT = 280;
export const WEBSITE_LIMIT = 500;
export const CONTENT_GROUP_COLOR = "#ffdd85";
export const OWNER_GROUP_COLOR = "#72defa";
export const SEARCH_AREA_COLOR = "#ff3b48";

export type PixelContent = { statement: string; websiteUrl: string };
export type PixelHighlights = { matching: number[]; other: number[]; search?: PixelOutline; purchaseOutline?: PixelOutline };
export type OwnedPixelSelection = PixelHighlights & {
  ownerPublicId: string;
  content: PixelContent | null;
  canEdit: boolean;
  shareCode?: string;
};

export function isPixelIndex(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value < COLUMNS * ROWS;
}

export function parseContentEdit(input: Record<string, unknown>) {
  const { indices, statement, websiteUrl } = input;
  if (!Array.isArray(indices) || !indices.length || indices.length > MAX_DRAWING_PIXELS ||
      !indices.every(isPixelIndex) || typeof statement !== "string" || typeof websiteUrl !== "string") return null;
  const text = statement.trim();
  let link = websiteUrl.trim();
  if ([...text].length > STATEMENT_LIMIT || text.includes("\0") || link.length > WEBSITE_LIMIT) return null;
  if (link) {
    try {
      const url = new URL(link);
      if (!["https:", "http:"].includes(url.protocol) || url.username || url.password ||
          link.includes("\0") || url.href.length > WEBSITE_LIMIT) return null;
      link = url.href;
    } catch {
      return null;
    }
  }
  return {
    indices: [...new Set(indices)].sort((a, b) => a - b),
    content: text || link ? { statement: text, websiteUrl: link } : null
  };
}
