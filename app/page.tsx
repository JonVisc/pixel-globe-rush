import { headers } from "next/headers";
import GlobeWorkspace from "@/components/GlobeWorkspace";
import { globeOrigin } from "@/lib/globe-origin";
import { homeDescription, homeTitle, pageMetadata } from "@/lib/site-metadata";

export const metadata = pageMetadata({ path: "/", title: homeTitle, description: homeDescription });

export default async function Home() {
  const request = await headers();
  return <GlobeWorkspace origin={globeOrigin(request.get("x-vercel-ip-country"), request.get("accept-language"))} />;
}
