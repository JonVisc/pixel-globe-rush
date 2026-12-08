import Link from "next/link";
import { pageMetadata } from "@/lib/site-metadata";

export const metadata = pageMetadata({
  path: "/purchase-terms",
  title: "Terms & Conditions | Pixel Globe Rush",
  description: "The terms for buying and using pixels on Pixel Globe Rush."
});

export default function PurchaseTermsPage() {
  return (
    <>
      <h1>Terms &amp; Conditions</h1>
      <p>Live checkout is unavailable.</p>

      <h2>What a purchase gets you</h2>
      <p>A confirmed purchase grants your account an exclusive, conditional right to display the selected pixels on Pixel Globe Rush for as long as the service makes those pixels available. You may use the editing and sharing features provided for those pixels, subject to these terms and the <Link href="/content-policy">Content Policy</Link>. A purchase conveys no ownership of geographic data, intellectual property, or the service itself. It carries no guarantee of audience, referrals, revenue, search ranking, or continuous availability.</p>
      <p><strong>Buying or owning pixels on Pixel Globe Rush grants no ownership, title, or other property rights in any physical land or real estate anywhere on Earth.</strong> This applies to the location shown by your pixels and to every other location.</p>

      <h2>Availability and payment</h2>
      <p>Painting, saving a draft, and entering card details do not reserve pixels. The same pixels may appear in several buyers’ drafts. Before taking payment, we must secure the entire reviewed selection. If any pixel becomes unavailable, we will cancel that attempt, preserve the draft for editing, and cancel any authorization for that attempt. Your card issuer may take time to release a pending authorization.</p>
      <p>The checkout review shows the pixel count, price, currency, and total before payment. The purchase is complete when we verify payment and confirm the pixels to your account.</p>

      <h2>Content and later edits</h2>
      <p>You are responsible for the colors, patterns, statements, links, and destinations you publish, including anything you change after purchase. You must have permission to use the material you submit. You authorize Pixel Globe Rush to store, display, and reproduce it as needed to operate the service, including on purchase previews and in private records kept for moderation or transaction review.</p>

      <h2>Suspension and permanent forfeiture</h2>
      <p>We may temporarily hide affected pixels or content during a review. A confirmed violation that results in final forfeiture ends the display and editing rights for the affected pixels. Those pixels become available for someone else to purchase. The buyer’s account is permanently barred from making future pixel purchases. Review, notice, and appeal procedures are described in the <Link href="/content-policy">Content Policy</Link>.</p>

      <h2>Refunds and disputes</h2>
      <p>A refund or payment dispute may leave the affected pixels unavailable while the transaction is reviewed. Forfeiture does not, on its own, determine whether a refund is owed. Nothing in these terms limits refund, dispute, or other rights that apply by law.</p>
    </>
  );
}
