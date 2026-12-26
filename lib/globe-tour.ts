import { ATLANTIC_CENTER } from "@/lib/atlantic-center";
import { CatmullRomCurve3, Quaternion, Vector3 } from "three";
import type { GlobeOrigin } from "@/lib/globe-origin";

export const TOUR_SECONDS = 50;

// Interpolate on the globe so crossing the date line never reverses direction.
function direction({ lat, lng }: GlobeOrigin) {
  return new Vector3().setFromSphericalCoords(1, (90 - lat) * Math.PI / 180, lng * Math.PI / 180);
}

const route = new CatmullRomCurve3([
  ATLANTIC_CENTER, // Atlantic wordmark
  { lat: -17, lng: -53 }, // Brazil
  { lat: 9, lng: -81 }, // Central America
  { lat: 38, lng: -100 },
  { lat: 63, lng: -151 }, // Alaska
  { lat: 60, lng: 154 }, // Eastern Russia
  { lat: 30, lng: 136 },
  { lat: -25, lng: 135 }, // Australia
  { lat: -3, lng: 114 }, // Indonesia
  { lat: 22, lng: 79 }, // India
  { lat: 55, lng: 60 }, // Urals
  { lat: 49, lng: 13 }, // Europe
  { lat: 0, lng: 20 }, // Central Africa
  { lat: 9, lng: -9 }
].map(direction), true);

export function idleGlobeOrbit(start: GlobeOrigin) {
  const current = direction(start);
  const samples = 500;
  let offset = 0;
  let closest = Infinity;
  for (let i = 0; i < samples; i++) {
    const distance = route.getPointAt(i / samples).normalize().distanceToSquared(current);
    if (distance < closest) {
      closest = distance;
      offset = i / samples;
    }
  }

  // Ease away any manual camera displacement while continuing along the route.
  const correction = new Quaternion().setFromUnitVectors(route.getPointAt(offset).normalize(), current);
  const identity = new Quaternion();
  const joinSeconds = Math.max(1, correction.angleTo(identity) * 4);
  return (elapsedSeconds: number) => {
    const point = route.getPointAt((offset + elapsedSeconds / TOUR_SECONDS) % 1).normalize();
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
