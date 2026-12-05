import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Pixel Earth — Explore the world, one pixel at a time",
  description: "A pixel-by-pixel interactive 3D globe. Select anywhere on Earth to discover the place beneath your cursor."
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
