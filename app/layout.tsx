import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/next";
import { BuyerAccountProvider } from "@/components/BuyerAccount";
import { buyerPublishableKey } from "@/lib/buyer-auth";
import { previewDeployment, siteOrigin } from "@/lib/site-metadata";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(siteOrigin()),
  applicationName: "Pixel Globe Rush",
  robots: previewDeployment() ? { index: false, follow: false } : undefined
};

export const viewport: Viewport = { viewportFit: "cover" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <BuyerAccountProvider publishableKey={buyerPublishableKey()}>{children}</BuyerAccountProvider>
        <Analytics />
      </body>
    </html>
  );
}
