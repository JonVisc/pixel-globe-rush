import Link from "next/link";
import type { ReactNode } from "react";
import BrandIdentity from "@/components/BrandIdentity";
import SiteInfoLinks from "@/components/SiteInfoLinks";

export default function DocumentShell({ children, currentPage }: { children: ReactNode; currentPage?: "why" | "learnings" }) {
  return (
    <div className="app-shell why-shell document-shell">
      <header className="topbar">
        <Link className="brand" href="/" aria-label="Pixel Globe Rush home">
          <BrandIdentity />
        </Link>
        <SiteInfoLinks currentPage={currentPage} />
      </header>
      {children}
    </div>
  );
}
