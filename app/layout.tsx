import type { Metadata, Viewport } from "next";
import { BuyerAccountProvider } from "@/components/BuyerAccount";
import { buyerAuthEnabled } from "@/lib/buyer-auth";
import "./globals.css";

const title = "Pixel Globe Rush — Explore the world, one pixel at a time";
const description = "A pixel-by-pixel interactive 3D globe. Select anywhere on Earth to discover the place beneath your cursor.";

export const metadata: Metadata = {
  title,
  description,
  openGraph: { type: "website", siteName: "Pixel Globe Rush", title, description },
  twitter: { card: "summary", title, description }
};

export const viewport: Viewport = { viewportFit: "cover" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body><BuyerAccountProvider enabled={buyerAuthEnabled()}>{children}</BuyerAccountProvider></body>
    </html>
  );
}
