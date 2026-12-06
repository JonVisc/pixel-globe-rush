export function logPixelInteraction(view: "globe" | "map", action: string, details: Record<string, unknown>) {
  if (process.env.NODE_ENV !== "production") {
    console.info(`[Pixel Globe Rush] ${view} ${action}`, details);
  }
}
