import type { MetadataRoute } from "next";
import { previewDeployment, siteOrigin } from "@/lib/site-metadata";

export default function robots(): MetadataRoute.Robots {
  const rules = { userAgent: "*", allow: "/", disallow: "/api/" };
  return previewDeployment() ? { rules } : { rules, sitemap: `${siteOrigin()}/sitemap.xml` };
}
