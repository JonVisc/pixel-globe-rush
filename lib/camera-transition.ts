import { useCallback, useEffect, useRef } from "react";

const DURATION_MS = 420;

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
      const progress = Math.max(0, Math.min(1, (now - started) / DURATION_MS));
      frame.current = progress < 1 ? requestAnimationFrame(step) : undefined;
      const eased = progress < 0.5 ? 4 * progress ** 3 : 1 - (-2 * progress + 2) ** 3 / 2;
      update(eased);
    }
    frame.current = requestAnimationFrame(step);
  }, [stop]);

  return { start, stop };
}
