import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:3210";

export default defineConfig({
  testDir: "./tests/browser",
  use: {
    baseURL,
    browserName: "chromium",
    launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
    contextOptions: { reducedMotion: "reduce" },
    viewport: { width: 1000, height: 650 }
  },
  webServer: {
    command: "npm run dev -- --hostname 127.0.0.1 --port 3210",
    url: baseURL,
    env: {
      DATABASE_URL: "",
      CLERK_SECRET_KEY: "",
      GEOCODING_CONTACT: "",
      NEXT_TELEMETRY_DISABLED: "1",
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "",
      NODE_ENV: "development",
      PIXEL_DRAWING_MOCK: "1",
      SITE_URL: "https://pixel-globe-rush.example",
      VERCEL_ENV: ""
    }
  }
});
