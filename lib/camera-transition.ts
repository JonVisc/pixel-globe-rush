import { clampUnit } from "@/lib/math";
import { useCallback, useEffect, useRef } from "react";

const DURATION_MS = 420;

export function cameraProgress(elapsedMs: number) {
  const progress = clampUnit(elapsedMs / DURATION_MS);
  return progress < 0.5 ? 4 * progress ** 3 : 1 - (-2 * progress + 2) ** 3 / 2;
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
