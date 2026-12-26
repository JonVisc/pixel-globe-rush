import { ATLANTIC_CENTER } from "@/lib/atlantic-center";
import { CatmullRomCurve3, Quaternion, Vector3 } from "three";
import type { GlobeOrigin } from "@/lib/globe-origin";

const TRAVEL_SECONDS = 50;
const LOGO_SECONDS = 3;
export const TOUR_SECONDS = TRAVEL_SECONDS + LOGO_SECONDS;

// Interpolate on the globe so crossing the date line never reverses direction.
function direction({ lat, lng }: GlobeOrigin) {
  return new Vector3().setFromSphericalCoords(1, (90 - lat) * Math.PI / 180, lng * Math.PI / 180);
}

const route = new CatmullRomCurve3([
  ATLANTIC_CENTER,
  { lat: 15, lng: -48 },
  { lat: 0, lng: -47 },
  { lat: -18, lng: -51 }, // Brazil
  { lat: -36, lng: -57 },
  { lat: -52, lng: -60 },
  { lat: -66, lng: -66 },
  { lat: -70, lng: -72 }, // Antarctic Peninsula
  { lat: -54, lng: -74 },
  { lat: -32, lng: -67 }, // Andes
  { lat: -13, lng: -66 },
  { lat: 7, lng: -73 },
  { lat: 17, lng: -77 }, // Caribbean
  { lat: 36, lng: -77 },
  { lat: 42, lng: -85 },
  { lat: 43, lng: -95 },
  { lat: 40, lng: -107 },
  { lat: 48, lng: -127 },
  { lat: 54, lng: -150 }, // North Pacific
  { lat: 52, lng: 177 },
  { lat: 54, lng: 143 },
  { lat: 48, lng: 132 },
  { lat: 29, lng: 121 }, // East China coast
  { lat: 4, lng: 131 },
  { lat: -24, lng: 144 }, // Eastern Australia
  { lat: -51, lng: 146 },
  { lat: -61, lng: 143 },
  { lat: -65, lng: 135 },
  { lat: -51, lng: 130 },
  { lat: -19, lng: 125 },
  { lat: -4, lng: 110 }, // Indonesia
  { lat: 10, lng: 103 },
  { lat: 15, lng: 86 },
  { lat: 16, lng: 77 }, // India
  { lat: 19, lng: 65 },
  { lat: 23, lng: 50 },
  { lat: 37, lng: 45 },
  { lat: 54, lng: 39 },
  { lat: 61, lng: 32 },
  { lat: 62, lng: 19 }, // Scandinavia
  { lat: 54, lng: 13 },
  { lat: 37, lng: 9 },
  { lat: 23, lng: 8 }, // Sahara
  { lat: 10, lng: 15 },
  { lat: 0, lng: 17 },
  { lat: -13, lng: 23 },
  { lat: -22, lng: 21 }, // Southern Africa
  { lat: -21, lng: 15 },
  { lat: -9, lng: 5 },
  { lat: 4, lng: -4 },
  { lat: 20, lng: -24 }
].map(direction), true);

// Ramp speed over the first and last second, keeping the moving time fixed.
function travelProgress(seconds: number) {
  const remaining = TRAVEL_SECONDS - seconds;
  if (seconds < 1) return seconds ** 2 / (2 * (TRAVEL_SECONDS - 1));
  if (remaining < 1) return 1 - remaining ** 2 / (2 * (TRAVEL_SECONDS - 1));
  return (seconds - 0.5) / (TRAVEL_SECONDS - 1);
}

export function idleGlobeOrbit(start: GlobeOrigin) {
  const current = direction(start);
  const samples = 500;
  let startTime = 0;
  let nearest = direction(ATLANTIC_CENTER);
  let closest = Infinity;
  for (let i = 0; i < samples; i++) {
    const seconds = i * TRAVEL_SECONDS / samples;
    const point = route.getPointAt(travelProgress(seconds)).normalize();
    const distance = point.distanceToSquared(current);
    if (distance < closest) {
      closest = distance;
      nearest = point;
      startTime = i === 0 ? 0 : LOGO_SECONDS + seconds;
    }
  }

  // Ease away any manual camera displacement while continuing along the route.
  const correction = new Quaternion().setFromUnitVectors(nearest, current);
  const identity = new Quaternion();
  const joinSeconds = Math.max(1, correction.angleTo(identity) * 4);
  return (elapsedSeconds: number) => {
    const time = (startTime + elapsedSeconds) % TOUR_SECONDS;
    const progress = travelProgress(Math.max(0, time - LOGO_SECONDS));
    const point = route.getPointAt(progress).normalize();
    if (elapsedSeconds < joinSeconds) {
      const t = elapsedSeconds / joinSeconds;
      point.applyQuaternion(correction.clone().slerp(identity, t * t * (3 - 2 * t)));
    }
    return {
      lat: Math.asin(point.y) * 180 / Math.PI,
      lng: Math.atan2(point.x, point.z) * 180 / Math.PI
    };
  };
}

export function tourPreview() {
  const orbit = idleGlobeOrbit(ATLANTIC_CENTER);
  const steps = 1440;
  return Array.from({ length: steps + 1 }, (_, i) => orbit(i * TOUR_SECONDS / steps));
}
