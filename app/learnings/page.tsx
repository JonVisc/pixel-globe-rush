import Link from "next/link";
import BrandIdentity from "@/components/BrandIdentity";
import SiteInfoLinks from "@/components/SiteInfoLinks";
import { CELL_AREA_KM2, COLUMNS, ROWS } from "@/lib/pixel-grid";
import { pageMetadata } from "@/lib/site-metadata";

export const metadata = pageMetadata({
  path: "/learnings",
  title: "Learnings | Pixel Globe Rush",
  description: "How Pixel Globe Rush shares one grid across two maps, models pixel ownership in PostgreSQL, and loads a million painted cells with a versioned cache."
});

export default function LearningsPage() {
  return (
    <div className="app-shell why-shell document-shell">
      <header className="topbar">
        <Link className="brand" href="/" aria-label="Pixel Globe Rush home">
          <BrandIdentity />
        </Link>
        <SiteInfoLinks currentPage="learnings" />
      </header>
      <main className="why-page story-page learnings-page">
        <article aria-labelledby="learnings-title">
          <div className="story-intro">
            <h1 id="learnings-title">Building Pixel Globe Rush</h1>
            <p>What I learned from making a globe you can paint, from keeping a pixel in the same place across two views to loading a map with a million painted cells.</p>
          </div>

          <div className="learnings-layout">
            <nav className="learnings-nav" aria-label="In this post">
              <a href="#one-grid">One grid, two views</a>
              <a href="#ownership">Storing ownership</a>
              <a href="#indexes">Choosing indexes</a>
              <a href="#caching">Caching the globe</a>
            </nav>

            <div className="learnings-sections">
              <section aria-labelledby="one-grid">
                <h2 id="one-grid">One grid, two views</h2>
                <p>A grid with evenly spaced latitude lines would give you less surface area per pixel as you moved toward the poles. I spaced the rows by the sine of latitude instead. That gives each of the {(COLUMNS * ROWS).toLocaleString("en-US")} cells about {Math.round(CELL_AREA_KM2)} km² of surface area in the spherical model, with some distortion of shape in the flat view. <a href="https://pubs.usgs.gov/pp/1395/report.pdf#page=89">USGS guide to equal-area projection</a></p>
                <p>The 3D globe turns a click into latitude and longitude and looks up the cell. The flat map turns a click on its canvas into the same grid coordinates. A cell has one <code>column:row</code> ID, so switching views keeps your selection and draft in place. Columns wrap at the antimeridian, which lets the two edges of the flat map meet on the globe.</p>
              </section>

              <section aria-labelledby="ownership">
                <h2 id="ownership">One drawing can span many rows</h2>
                <p>A drawing is one PostgreSQL record with a list of cell indexes and colors. It can span several rows of the map or include disconnected islands of pixels. Each claimed cell also gets its own row in <code>pixel_claims</code>, linked back to that drawing. The drawing preserves the purchase as a group, and the claim table’s primary key gives PostgreSQL a way to enforce one claim per cell when two buyers want the same spot.</p>
                <p>Grid rows also give us a way to fetch pixels in bands. The database stores each cell as <code>row × columns + column</code>. An integer range can therefore cover 48 consecutive grid rows. Each feed band uses that range to fetch just its own cells, even when a single drawing crosses several bands.</p>
              </section>

              <section aria-labelledby="indexes">
                <h2 id="indexes">Index the queries you run</h2>
                <p>The public feed reads confirmed pixels in index order. Its partial index contains only claims where <code>expires_at IS NULL</code>, the marker for a confirmed claim. A separate index on <code>drawing_id</code> helps a shared purchase link find the cells that belong to it. Both indexes have a storage cost. At full purchasable occupancy, PostgreSQL used about 161 MiB, including 70 MiB for indexes on the claim table. <a href="https://www.postgresql.org/docs/current/indexes-partial.html">PostgreSQL’s guide to partial indexes</a></p>
                <p>Draft overlap taught me to look at the query plan. An index on the draft timestamp left the measured query scanning the table, and PostgreSQL skipped a candidate JSON index for a rewrite of the overlap check. A prototype with a separate row per draft pixel made overlap reads much faster in that benchmark, with extra rows and writes to maintain. Running <code>EXPLAIN ANALYZE</code> with realistic data made that trade-off visible. <a href="https://www.postgresql.org/docs/current/using-explain.html">PostgreSQL’s guide to query plans</a></p>
              </section>

              <section aria-labelledby="caching">
                <h2 id="caching">Cache the picture in pieces</h2>
                <p>The original feed paged through every confirmed pixel. The current feed sends a coarse overview first, plus a list of bands and their content hashes. The browser fetches the detailed bands in parallel. When a purchase changes a band, that band gets a new hash and the unchanged bands can be reused. Purchase decisions still check current claims in PostgreSQL.</p>
                <figure className="learnings-benchmark">
                  <table>
                    <caption>Local benchmark with 1,054,278 confirmed pixels</caption>
                    <thead><tr><th scope="col">Measure</th><th scope="col">Old feed</th><th scope="col">Banded feed</th></tr></thead>
                    <tbody>
                      <tr><th scope="row">Requests</th><td>211</td><td>23</td></tr>
                      <tr><th scope="row">Uncompressed data</th><td>19.6 MiB</td><td>7.1 MiB</td></tr>
                      <tr><th scope="row">Browser load</th><td>6.7 s</td><td>2.8 s</td></tr>
                    </tbody>
                  </table>
                  <figcaption>Measured in Chromium against a local server with synthetic pixel art. The banded run used a warm server cache.</figcaption>
                </figure>
                <p>Individual database pages were already fast in the local benchmark. The browser still had to fetch 211 of them in sequence. Timing the full load exposed a bottleneck that the query timings alone would have missed.</p>
              </section>
            </div>
          </div>
        </article>
        <div className="story-actions">
          <Link className="story-explore" href="/">Explore the globe</Link>
          <Link href="/why">Why I built it</Link>
        </div>
      </main>
    </div>
  );
}
