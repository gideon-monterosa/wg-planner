/**
 * Where the shape editor's touch targets go, in screen pixels. Every target is at least 44 px across; the one that
 * moves a thing and the ones that drag its edges never overlap, however small the thing is drawn.
 */
import type { Rect } from "../../../shared/plan.ts";

/** Radius of a handle's target. */
export const HANDLE_HIT = 22;

/** How far outside the edge a handle's centre sits, for a thing drawn `size` px long in that direction. */
export const handleOffset = (size: number): number => Math.max(HANDLE_HIT, 2 * HANDLE_HIT - size / 2);

/** The rect (plan metres, `scale` px per metre) grown to at least 44 px in both directions, around its centre. */
export function bodyTarget(r: Rect, scale: number): Rect {
  const grow = (size: number) => Math.max(0, (2 * HANDLE_HIT) / scale - size) / 2;
  const gx = grow(r[2] - r[0]);
  const gy = grow(r[3] - r[1]);
  return [r[0] - gx, r[1] - gy, r[2] + gx, r[3] + gy];
}
