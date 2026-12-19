import { useCallback, useEffect, useRef } from "react";

const DURATION_MS = 420;

export function cameraProgress(elapsedMs: number) {
  const progress = Math.max(0, Math.min(1, elapsedMs / DURATION_MS));
  return progress < 0.5 ? 4 * progress ** 3 : 1 - (-2 * progress + 2) ** 3 / 2;
}

export function idleGlobeOrbit({ lat, lng }: { lat: number; lng: number }) {
  const latitudeRange = 38;
  const startingLatitude = Math.max(-latitudeRange, Math.min(latitudeRange, lat));
  const startPhase = Math.asin(startingLatitude / latitudeRange);

  return (elapsedSeconds: number) => {
    const phase = startPhase - 2 * Math.PI * elapsedSeconds / 104;
    const settle = Math.max(0, 1 - elapsedSeconds / 18);
    return {
      lat: latitudeRange * Math.sin(phase) + (lat - startingLatitude) * settle ** 2,
      lng: lng - 2.4 * elapsedSeconds
    };
  };
}

export function useCameraTransition() {
  const frame = useRef<number | undefined>(undefined);
  const stop = useCallback(() => {
    if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    frame.current = undefined;
  }, []);

  useEffect(() => stop, [stop]);

  const start = useCallback((update: (progress: number) => void) => {
    stop();
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      update(1);
      return;
    }

    const started = performance.now();
    function step(now: number) {
      const elapsed = now - started;
      frame.current = elapsed < DURATION_MS ? requestAnimationFrame(step) : undefined;
      update(cameraProgress(elapsed));
    }
    frame.current = requestAnimationFrame(step);
  }, [stop]);

  return { start, stop };
}
