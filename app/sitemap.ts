import type { MetadataRoute } from "next";
import { canonicalUrl, previewDeployment } from "@/lib/site-metadata";

export default function sitemap(): MetadataRoute.Sitemap {
  if (previewDeployment()) return [];
  return ["/", "/why", "/learnings", "/purchase-terms", "/content-policy"].map((path) => ({ url: canonicalUrl(path) }));
}
