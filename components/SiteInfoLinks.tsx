import Link from "next/link";

export default function SiteInfoLinks({ currentPage, onShowWelcome }: { currentPage?: "why" | "learnings"; onShowWelcome?: () => void }) {
  return (
    <nav className="site-info-links" aria-label="Site information">
      {onShowWelcome && <button className="about-link" type="button" onClick={onShowWelcome}>How it works</button>}
      <Link className="about-link" href="/why" aria-current={currentPage === "why" ? "page" : undefined}>Why</Link>
      <Link className="about-link" href="/learnings" aria-current={currentPage === "learnings" ? "page" : undefined}>Learnings</Link>
      <Link className="about-link" href="/purchase-terms">Terms &amp; Conditions</Link>
    </nav>
  );
}
