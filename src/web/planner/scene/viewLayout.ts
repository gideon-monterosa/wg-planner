/**
 * Screen-space maths for the planner's scene: fitting the room into the visible part of the canvas, choosing which
 * labels to show when they would overlap, and how near a finger is to a piece. Pure functions, no DOM, no three.js.
 */
import type { Rect } from "../../../shared/plan.ts";

/** Canvases narrower than this (CSS px) use the compact dimension lines and margins. */
export const COMPACT_W = 640;

/* ---- fitting the room ---- */

export interface FitMargins {
  /** Metres around the room (walls, dimension lines): left, top, right, bottom. */
  m: readonly [number, number, number, number];
  /** Extra pixels outside of those (half a dimension label, air): left, top, right, bottom. */
  px: readonly [number, number, number, number];
}

/** Room for the wide dimension lines (two rows) on every side. */
export const WIDE_MARGINS: FitMargins = { m: [1.55, 1.3, 1.55, 1.3], px: [0, 0, 0, 0] };
/** Only the total width (top) and depth (right) close to the walls: see `compactDims` in roomMeshes.ts. */
export const COMPACT_MARGINS: FitMargins = { m: [0.15, 0.5, 0.45, 0.15], px: [8, 14, 14, 8] };

/** A top-down view: metres per CSS pixel and the plan point at the canvas's top left corner. */
export interface PlanFit {
  perPx: number;
  x: number;
  y: number;
}

/** The view that shows `bounds` as large as possible, centred between the insets of a `width` × `height` canvas. */
export function fitPlan(bounds: Rect, width: number, height: number, insets: { top: number; bottom: number }, margins: FitMargins): PlanFit {
  const { m, px } = margins;
  const w = bounds[2] - bounds[0] + m[0] + m[2];
  const h = bounds[3] - bounds[1] + m[1] + m[3];
  const freeW = Math.max(1, width - px[0] - px[2]);
  const freeH = Math.max(1, height - insets.top - insets.bottom - px[1] - px[3]);
  const perPx = Math.max(w / freeW, h / freeH);
  return {
    perPx,
    x: bounds[0] - m[0] - (freeW * perPx - w) / 2 - px[0] * perPx,
    y: bounds[1] - m[1] - (freeH * perPx - h) / 2 - (px[1] + insets.top) * perPx,
  };
}

/* ---- labels ---- */

/** A label's box on screen, by its centre. Lower `priority` wins. */
export interface LabelBox {
  x: number;
  y: number;
  w: number;
  h: number;
  priority: number;
}

/**
 * Which labels to show: greedily by priority (then in the given order), skipping those that touch one already
 * placed (`gap` px apart at least) or that don't lie fully inside `area` [left, top, right, bottom].
 */
export function declutter(boxes: readonly LabelBox[], area: Rect, gap = 2): boolean[] {
  const shown = boxes.map(() => false);
  const placed: LabelBox[] = [];
  const order = boxes.map((_, i) => i).sort((a, b) => boxes[a]!.priority - boxes[b]!.priority || a - b);
  for (const i of order) {
    const b = boxes[i]!;
    if (b.x - b.w / 2 < area[0] || b.x + b.w / 2 > area[2] || b.y - b.h / 2 < area[1] || b.y + b.h / 2 > area[3]) continue;
    if (placed.some((o) => Math.abs(o.x - b.x) < (o.w + b.w) / 2 + gap && Math.abs(o.y - b.y) < (o.h + b.h) / 2 + gap)) continue;
    placed.push(b);
    shown[i] = true;
  }
  return shown;
}

/** Whether a furniture name belongs on a piece drawn `pieceW` px wide: it may stick out by half the piece's width. */
export const nameFits = (labelW: number, pieceW: number): boolean => labelW <= pieceW * 1.5;

/* ---- touch ---- */

/** Distance in px from a point to a convex or concave polygon (0 inside). */
export function distToPolygon(x: number, y: number, poly: readonly (readonly [number, number])[]): number {
  let inside = false;
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j]!;
    const [bx, by] = poly[i]!;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    const dx = bx - ax;
    const dy = by - ay;
    const len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len)) : 0;
    best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return inside ? 0 : best;
}
