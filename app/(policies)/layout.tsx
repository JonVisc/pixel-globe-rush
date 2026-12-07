import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import SiteInfoLinks from "@/components/SiteInfoLinks";

export const metadata: Metadata = { robots: { index: false } };

export default function PolicyLayout({ children }: { children: ReactNode }) {
  return (
    <div className="app-shell why-shell document-shell">
      <header className="topbar">
        <Link className="brand" href="/" aria-label="Pixel Globe Rush home">
          <span className="brand-mark" aria-hidden="true">◈</span>
          <span>PIXEL <span className="brand-light">GLOBE RUSH</span></span>
        </Link>
        <SiteInfoLinks />
      </header>
      <main className="why-page policy-page">
        {children}
        <Link className="why-return" href="/">Explore the globe</Link>
      </main>
    </div>
  );
}
