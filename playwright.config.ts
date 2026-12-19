import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:3210";
const checkoutDatabase = process.env.TEST_CHECKOUT_DATABASE_URL ?? "";

export default defineConfig({
  testDir: "./tests/browser",
  use: {
    baseURL,
    browserName: "chromium",
    launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
    contextOptions: { reducedMotion: "reduce" },
    storageState: {
      cookies: [],
      origins: [{ origin: baseURL, localStorage: [{ name: "pixel-globe-rush:welcome-seen:v1", value: "1" }] }]
    },
    viewport: { width: 1000, height: 650 }
  },
  webServer: {
    command: "node scripts/start-browser-test-server.mjs --hostname 127.0.0.1 --port 3210",
    url: baseURL,
    gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
    env: {
      DATABASE_URL: checkoutDatabase,
      CLERK_SECRET_KEY: "",
      GEOCODING_CONTACT: "",
      NEXT_TELEMETRY_DISABLED: "1",
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "",
      NODE_ENV: "development",
      PIXEL_DRAWING_MOCK: checkoutDatabase ? "0" : "1",
      PIXEL_SIMULATED_CHECKOUT: checkoutDatabase ? "1" : "0",
      SITE_URL: "https://pixel-globe-rush.example",
      VERCEL_ENV: ""
    }
  }
});
