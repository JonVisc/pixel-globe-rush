import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Draft Content Policy | Pixel Globe Rush",
  description: "The proposed content and moderation rules for pixels, statements, and linked websites."
};

export default function ContentPolicyPage() {
  return (
    <>
      <h1>Content Policy</h1>
      <p className="policy-draft">Draft for review. This policy is not in effect.</p>

      <h2>What the rules cover</h2>
      <p>These rules apply to pixel colors and patterns, statements, and linked websites. They apply after purchase as well, including edits, redirects, and changes to a linked page that make it violate this policy.</p>

      <h2>Prohibited content</h2>
      <ul>
        <li>Targeted harassment, derogatory attacks, or slurs directed at a person or group, and content promoting hatred or discrimination.</li>
        <li>Credible threats, encouragement of violence, or exploitation or abuse of minors.</li>
        <li>Publication of private personal information without consent, impersonation, or deceptive claims about affiliation.</li>
        <li>Fraud, phishing, malware, or links designed to conceal a prohibited destination.</li>
        <li>Content that is unlawful or that infringes another person’s rights.</li>
      </ul>

      <h2>Reports and review</h2>
      <p>A report asks us to review a specific pixel or its content. If a violation is credible and needs immediate attention, we may temporarily hide the affected pixels while we review the evidence. A confirmed violation that results in final forfeiture releases the affected pixels for another buyer and permanently bars the offending account from future purchases under the <Link href="/purchase-terms">Terms &amp; Conditions</Link>.</p>

      <h2>Notice and appeal</h2>
      <p>We will tell the buyer which pixels are affected, what rule we applied, and how to appeal, except where providing notice would be unlawful or create a safety risk. A report by itself cannot cause forfeiture. A moderator reviews the evidence and any appeal before a final forfeiture decision. We may limit what evidence we share to protect another person’s privacy or safety.</p>
    </>
  );
}
