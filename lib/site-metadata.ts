import type { Metadata } from "next";

const siteName = "Pixel Globe Rush";
const defaultOrigin = "https://pixel-globe-rush.vercel.app";
export const socialImageSize = { width: 1200, height: 630 };

function httpsOrigin(value: string | undefined) {
  if (!value) return;
  const url = URL.parse(value.trim());
  if (url?.protocol === "https:" && !url.username && !url.password) return url.origin;
}

export function siteOrigin() {
  const vercelDomain = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return httpsOrigin(process.env.SITE_URL) ?? (vercelDomain ? httpsOrigin(`https://${vercelDomain}`) : undefined) ?? defaultOrigin;
}

export function previewDeployment() {
  return process.env.VERCEL_ENV === "preview";
}

export function canonicalUrl(path: string) {
  return path === "/" ? siteOrigin() : new URL(path, siteOrigin()).href;
}

export const homeTitle = "Pixel Globe Rush | Paint Your Part of the World";
export const homeDescription = "Explore the world one pixel at a time. Search for a city, paint a spot on the globe, and share the places that matter to you.";

export function pageMetadata({ path, title, description, imagePath = "/social-image", imageAlt = "Pixel Globe Rush world map" }: {
  path: string;
  title: string;
  description: string;
  imagePath?: string;
  imageAlt?: string;
}): Metadata {
  const url = canonicalUrl(path);
  const images = [{ url: new URL(imagePath, siteOrigin()), alt: imageAlt, ...socialImageSize }];
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { type: "website", locale: "en_US", siteName, url, title, description, images },
    twitter: { card: "summary_large_image", title, description, images }
  };
}
