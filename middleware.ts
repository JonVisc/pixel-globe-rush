import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import type { NextFetchEvent, NextRequest } from "next/server";
import { buyerAuthEnabled } from "@/lib/buyer-auth";

const withClerk = clerkMiddleware();
export default async function middleware(request: NextRequest, event: NextFetchEvent) {
  if (!buyerAuthEnabled()) return NextResponse.next();
  const response = await withClerk(request, event);
  if (response?.headers.get("x-middleware-rewrite") === request.url) {
    // Keep Clerk's request header overrides and let Next continue routing.
    // A rewrite to the same request can loop when the dev server binds to an IP.
    response.headers.delete("x-middleware-rewrite");
    response.headers.set("x-middleware-next", "1");
  }
  return response;
}

export const config = {
  matcher: ["/", "/s/:code", "/api/drawing", "/api/drawing/hold", "/api/drawing/simulated-checkout", "/api/drawing/stripe-checkout", "/api/drawing/overlap", "/api/drawing/previews", "/api/pixels/content"]
};
