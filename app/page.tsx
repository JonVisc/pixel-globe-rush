import { headers } from "next/headers";
import GlobeWorkspace from "@/components/GlobeWorkspace";
import { globeOrigin } from "@/lib/globe-origin";

export default async function Home() {
  const request = await headers();
  return <GlobeWorkspace origin={globeOrigin(request.get("x-vercel-ip-country"), request.get("accept-language"))} />;
}
