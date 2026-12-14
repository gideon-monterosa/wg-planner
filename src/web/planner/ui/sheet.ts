/** The bottom sheet's stops (pure): how tall each one is and where a drag or a tap ends up. */
export type SheetStop = "peek" | "half" | "full";
export type SheetHeights = Record<SheetStop, number>;

const ORDER: readonly SheetStop[] = ["peek", "half", "full"];
/** Content that should at least show at half, also when the header is tall. */
const MIN_BODY = 120;
/** Canvas left above the sheet at full: a sliver, so the toolbar under it isn't cut in half. */
const FULL_GAP = 8;
/** px/ms: a faster release moves on to the next stop instead of the nearest one. */
const FLING = 0.4;

/** Stop heights in px for a container; `peek` is the measured handle, header and safe area. */
export function sheetHeights(container: number, peek: number): SheetHeights {
  const full = Math.max(peek, container - FULL_GAP);
  const half = Math.min(full, Math.max(Math.round(container * 0.5), peek + MIN_BODY));
  return { peek, half, full };
}

/** Where a drag released at `height` settles; `velocity` in px/ms, positive = upwards. */
export function settleStop(height: number, velocity: number, h: SheetHeights): SheetStop {
  if (velocity >= FLING) return ORDER.find((s) => h[s] > height) ?? "full";
  if (velocity <= -FLING) return ORDER.toReversed().find((s) => h[s] < height) ?? "peek";
  return ORDER.reduce((best, s) => (Math.abs(h[s] - height) < Math.abs(h[best] - height) ? s : best), "peek" as SheetStop);
}

/** Tapping the handle: peek ↔ half, and full goes back to half. */
export const tapStop = (stop: SheetStop): SheetStop => (stop === "half" ? "peek" : "half");

/** The next stop up (1) or down (-1), for the arrow keys. */
export const stepStop = (stop: SheetStop, dir: 1 | -1): SheetStop => ORDER[Math.min(2, Math.max(0, ORDER.indexOf(stop) + dir))]!;

export interface DragSample {
  t: number;
  y: number;
}
/** Upward speed (px/ms) over the last 100 ms before `now`; 0 when the finger had stopped. */
export function releaseVelocity(samples: readonly DragSample[], now: number): number {
  const recent = samples.filter((s) => now - s.t <= 100);
  const a = recent[0];
  const b = recent[recent.length - 1];
  return a && b && b.t > a.t ? (a.y - b.y) / (b.t - a.t) : 0;
}
