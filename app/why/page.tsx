import Link from "next/link";
import BrandIdentity from "@/components/BrandIdentity";
import SiteInfoLinks from "@/components/SiteInfoLinks";
import { pageMetadata } from "@/lib/site-metadata";

export const metadata = pageMetadata({
  path: "/why",
  title: "Why Pixel Globe Rush?",
  description: "How a pixel billboard inspired an interactive globe, and what coastline data and equal-area mapping taught us while building it."
});

export default function WhyPage() {
  return (
    <div className="app-shell why-shell document-shell">
      <header className="topbar">
        <Link className="brand" href="/" aria-label="Pixel Globe Rush home">
          <BrandIdentity />
        </Link>
        <SiteInfoLinks currentPage="why" />
      </header>
      <main className="why-page story-page">
        <div className="story-intro">
          <h1>Why Pixel Globe Rush?</h1>
          <p>I wanted to build a project around a simple idea. Sell small pieces of a digital globe where people can leave a message, link to a project, or claim a place that matters to them. The starting point was an online pixel billboard. <a href="https://1millionpixel.com/">1millionpixel.com</a></p>
        </div>
        <div className="story-sections">
          <section>
            <h2>Why put it on a globe?</h2>
            <p>A spot on Earth can already mean something to you. Putting the pixels on a globe gives people a reason to pick a particular place. It also gave me a math problem to work through. A regular latitude and longitude grid makes cells smaller near the poles, so I used an equal-area grid to give each pixel the same area on Earth.</p>
          </section>
          <section>
            <h2>What I wanted to learn</h2>
            <p>I got to work with coastline and place-name datasets I hadn’t used before, measure where PostgreSQL indexes help, and work through the rules for ownership when two people want the same pixel. Even a coastline raises a design question. If a corner of a pixel touches land, should that pixel and its neighbors be available? On this globe, both are.</p>
          </section>
          <section>
            <h2>The business side</h2>
            <p>Honestly, I think this can be good advertising for businesses, and I&apos;d love for it to help pay off my mortgage. If a business pays for pixels, I want them to get something they&apos;re excited to share, like an ad people can find by zooming in on their headquarters. Putting the original pixel homepage idea on an interactive globe felt like a fun way to give it new life.</p>
          </section>
        </div>
        <p className="story-closing">Nothing revolutionary, but it aligns with my mindset of always learning, always improving and if I can apply it to something that people find interesting, I&apos;m glad you are along for the adventure. :-)</p>
        <div className="story-actions">
          <Link className="story-explore" href="/">Explore the globe</Link>
          <Link href="/content-policy">Content Policy</Link>
        </div>
      </main>
    </div>
  );
}
