import Link from "next/link";
import type { ReactNode } from "react";
import DocumentShell from "@/components/DocumentShell";

export default function PolicyLayout({ children }: { children: ReactNode }) {
  return (
    <DocumentShell>
      <main className="why-page policy-page">
        {children}
        <Link className="why-return" href="/">Explore the globe</Link>
      </main>
    </DocumentShell>
  );
}
