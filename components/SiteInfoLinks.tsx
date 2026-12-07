import Link from "next/link";

export default function SiteInfoLinks({ onWhyPage = false }: { onWhyPage?: boolean }) {
  return (
    <nav className="site-info-links" aria-label="Site information">
      <Link className="about-link" href="/why" aria-current={onWhyPage ? "page" : undefined}>Why</Link>
      <Link className="about-link" href="/purchase-terms">Terms &amp; Conditions</Link>
    </nav>
  );
}
