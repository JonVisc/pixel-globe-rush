# Pixel Earth

Pixel Earth is an interactive atlas built with Next.js 15, React 19, TypeScript, and react-globe.gl. Select a geographic pixel on the 3D globe or the equal-area map to see the same cell ID, coordinates, area, and available location details.

## Run locally

Use Node.js 22 or later.

```sh
npm ci
npm run dev
```

Open http://localhost:3000. To run a production build, use `npm run build` followed by `npm start`. The project also provides `npm run lint` and `npm run typecheck`.

## Tests

Run `npm test` for the TypeScript tests in `tests/`. They cover the shared grid, click and drag detection, camera easing, location lookups, and Wikipedia links. The place API tests mock the geocoder, so they run without credentials or network access.

## Explore

- Both views fill the viewport. Selecting a pixel opens a details panel and centers the pixel in the open space. Close the panel with its close button or Escape.
- **Globe** · Drag to rotate and scroll to zoom. Individual cells and sharper coastlines appear at close zoom. Select a cell to highlight it and center the globe on it. The 3D view requires WebGL 2.
- **Equal-area map** · Use the scroll wheel or zoom buttons to show individual cells, and drag to pan at higher zoom. Select **World view** to reset the map. With the map focused, use the arrow keys to move one cell at a time.
- Switch views to carry the selection with you. The information panel shows the cell immediately and fills in geographic context as it becomes available.

## Geographic grid

`lib/pixel-grid.ts` defines a single cylindrical equal-area grid using a sphere with a radius of 6,371.0088 km and the projection `x = R × longitude`, `y = R × sin(latitude)`, with angles in radians. The grid has 3,281 columns and 1,044 rows. Each cell covers about 148.9 km², roughly the area of a 12.2 km square. The two surface dimensions vary with latitude.

IDs use `column:row` with zero-based indices from the western edge and the north pole. Longitude wraps at the antimeridian. Both views resolve clicks against the full grid and draw individual cell boundaries when they are large enough to read.

One million land-equivalent cells is an area estimate based on approximately 149 million km² of land. The project does not count land-intersecting or partially covered coastal cells. The coarse coastline and country data are intended for world-scale context and omit some small islands and coastal detail.

## Location data

- World geometry and the offline country and nearby-city lookups use [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) 1:110m land, admin-0 countries, and populated places.
- Reverse geocoding looks up the cell center and shows the neighborhood, city, and region when those details are available. A cell can cover several neighborhoods. If geocoding is unavailable, the atlas shows the country and nearby populated place from its bundled data when available.
- To enable [Nominatim reverse geocoding](https://nominatim.org/release-docs/latest/api/Reverse/), copy `.env.example` to `.env.local` and set `GEOCODING_CONTACT` to your email or website. Set `NOMINATIM_REVERSE_URL` to your provider’s reverse endpoint for hosted or self-hosted service. The default public endpoint is subject to the [OpenStreetMap usage policy](https://operations.osmfoundation.org/policies/nominatim/). The route caches successful results and limits requests within each server process.
