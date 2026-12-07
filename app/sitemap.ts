import type { MetadataRoute } from "next";
import { canonicalUrl, previewDeployment } from "@/lib/site-metadata";

export default function sitemap(): MetadataRoute.Sitemap {
  if (previewDeployment()) return [];
  return ["/", "/why"].map((path) => ({ url: canonicalUrl(path) }));
}
