import type { Ceiling, FloorPlan } from "../../../shared/plan.ts";

/**
 * Ceiling height at plan point (x, y). Gable: min(flatH, north slope, south slope); y is clamped to the eaves
 * (outside them the kneewall height holds), as the artifact's `ceilZ(y) = min(flat, hN + tan·max(0, y))`.
 * The roof ridge runs along x, so x does not matter today; it is taken for future ceiling types.
 */
export function ceilingAt(ceiling: Ceiling, _x: number, y: number): number {
  if (ceiling.type === "flat") return ceiling.h;
  const t = Math.tan((ceiling.pitchDeg * Math.PI) / 180);
  const north = ceiling.northKneewallH + t * Math.max(0, y - ceiling.northEaveY);
  const south = ceiling.southKneewallH + t * Math.max(0, ceiling.southEaveY - y);
  return Math.min(ceiling.flatH, north, south);
}

/** The room's own ceiling if it overrides the floor's, else the floor's. */
export function roomCeiling(plan: FloorPlan, roomKey: string): Ceiling {
  return plan.rooms.find((r) => r.key === roomKey)?.ceiling ?? plan.ceiling;
}

/**
 * Where each slope reaches height `h` (the artifact's `yAt(h)`), for headroom contour lines drawn along x.
 * `north`: y on the north slope (ceiling < h north of it); `south`: y on the south slope (ceiling < h south of it).
 * A side is null when that slope never has height `h` (h below the kneewall or at/above the flat ceiling), or for
 * a flat ceiling.
 */
export function yAtHeight(ceiling: Ceiling, h: number): { north: number | null; south: number | null } {
  if (ceiling.type === "flat") return { north: null, south: null };
  const t = Math.tan((ceiling.pitchDeg * Math.PI) / 180);
  const ok = (kneewall: number) => h > kneewall && h <= ceiling.flatH;
  return {
    north: ok(ceiling.northKneewallH) ? ceiling.northEaveY + (h - ceiling.northKneewallH) / t : null,
    south: ok(ceiling.southKneewallH) ? ceiling.southEaveY - (h - ceiling.southKneewallH) / t : null,
  };
}

/**
 * Where the flat ceiling starts on each slope (the artifact's `yb = max(0, yAt(flat))`); the slope zone is
 * north of `north` and south of `south`. Null for a flat ceiling.
 */
export function flatCeilingStart(ceiling: Ceiling): { north: number; south: number } | null {
  if (ceiling.type === "flat") return null;
  const t = Math.tan((ceiling.pitchDeg * Math.PI) / 180);
  return {
    north: ceiling.northEaveY + Math.max(0, ceiling.flatH - ceiling.northKneewallH) / t,
    south: ceiling.southEaveY - Math.max(0, ceiling.flatH - ceiling.southKneewallH) / t,
  };
}

/**
 * Headroom contour lines to draw for heights `hs` (the artifact draws 1.80 / 2.00 / 2.20 m), limited to the
 * y range `[y0, y1]` of a room: only lines strictly inside the slope zone (2 cm margins, as the artifact).
 */
export function headroomLines(ceiling: Ceiling, hs: readonly number[], y0: number, y1: number): { h: number; y: number; side: "north" | "south" }[] {
  const flat = flatCeilingStart(ceiling);
  if (!flat) return [];
  const out: { h: number; y: number; side: "north" | "south" }[] = [];
  for (const h of hs) {
    const at = yAtHeight(ceiling, h);
    if (at.north != null && at.north > Math.max(y0, ceiling.type === "gable" ? ceiling.northEaveY : y0) + 0.02 && at.north < flat.north - 0.02 && at.north < y1) out.push({ h, y: at.north, side: "north" });
    if (at.south != null && at.south > flat.south + 0.02 && at.south < Math.min(y1, ceiling.type === "gable" ? ceiling.southEaveY : y1) - 0.02 && at.south > y0) out.push({ h, y: at.south, side: "south" });
  }
  return out;
}
