# Repository Guidelines

## Project Structure

- `app/` contains the Next.js App Router page, layout, and global CSS. `app/api/place/route.ts` handles coordinate validation and location lookup.
- `components/` contains the interactive 3D globe and equal-area map. Keep projection and cell ID logic in `lib/pixel-grid.ts` so both views and the API use the same grid.
- `lib/` also contains land rendering, offline place lookup, and shared place types. `data/` holds Natural Earth country and populated-place data, and `public/land.json` supplies land geometry to both views.

## Build and Development

Use Node.js 22 or later and follow the pnpm workflow in `README.md`.

- `pnpm install --frozen-lockfile` installs dependencies from `pnpm-lock.yaml`.
- `pnpm run dev` starts the development server at `http://localhost:3000`.
- `pnpm run build` creates a production build. Run `pnpm start` to serve it locally.
- `pnpm run lint` runs ESLint with the Next.js Core Web Vitals and TypeScript rules. `pnpm run typecheck` checks types without emitting JavaScript.
- `pnpm test` runs the TypeScript tests in `tests/`.

## Coding Style

Use strict TypeScript, two-space indentation, double quotes, and semicolons. Use PascalCase for React components and their filenames, camelCase for functions and variables, and kebab-case for utility filenames such as `pixel-grid.ts`. Use `@/` for project-root imports and `import type` for type-only dependencies.

## Testing

Use Node’s built-in test runner and name test files `*.test.ts`. Mock external services and run `pnpm test`, lint, and type checks. Manually verify affected interactions in a browser. For grid or UI changes, confirm that a selection keeps the same cell ID when switching views, and check keyboard navigation in the map. For API changes, verify land and water responses and confirm that invalid coordinates return HTTP 400. The globe requires a WebGL 2 browser.

## Commits and Pull Requests

Use short, imperative commit subjects such as `Fix map selection at the antimeridian`. In each pull request, summarize the change, list the checks you ran, link a related issue when available, and attach screenshots for visible UI changes.

## Local Configuration

To enable optional Nominatim reverse geocoding, copy `.env.example` to `.env.local` and set `GEOCODING_CONTACT`. Keep local environment files out of commits.
