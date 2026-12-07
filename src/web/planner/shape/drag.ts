/**
 * Dragging in the shape editor as a pure function: what is dragged (a rectangle edge, a wall, an opening…), the
 * plan when the drag started and the pointer's offset since then → the new plan. Snaps to 1 cm and to neighbouring
 * walls and room edges within 5 cm.
 */
import type { FloorPlan, Rect } from "../../../shared/plan.ts";
import {
  alongX, clampOpening, edgeAxis, edgeValue, MIN_OPENING, MIN_ROOM_SIDE, mm, setEdge, setWallRect, snapCandidates, snapMoveRect,
  snapValue, updateRoom, updateWall, wallSpan, type Edge,
} from "./geom.ts";

export type DragTarget =
  | { t: "rectEdge"; room: string; i: number; edge: Edge }
  | { t: "rectMove"; room: string; i: number }
  | { t: "wallEdge"; id: string; edge: Edge }
  | { t: "wallMove"; id: string }
  | { t: "fixtureEdge"; id: string; edge: Edge }
  | { t: "fixtureMove"; id: string }
  | { t: "openingMove"; wallId: string; id: string }
  | { t: "openingEnd"; wallId: string; id: string; end: "from" | "to" };

export interface Candidates {
  x: number[];
  y: number[];
}

/** Snap targets for a drag: everything on the floor except the dragged thing itself. */
export function dragCandidates(plan: FloorPlan, target: DragTarget): Candidates {
  switch (target.t) {
    case "rectEdge":
    case "rectMove":
      return snapCandidates(plan, { rect: { room: target.room, index: target.i } });
    case "wallEdge":
    case "wallMove":
      return snapCandidates(plan, { wall: target.id });
    case "fixtureEdge":
    case "fixtureMove":
      return snapCandidates(plan, { fixture: target.id });
    default:
      return { x: [], y: [] };
  }
}

function dragRect(r: Rect, edge: Edge | null, dx: number, dy: number, cand: Candidates, min: number): Rect {
  if (!edge) return snapMoveRect(r, dx, dy, cand);
  const axis = edgeAxis(edge);
  const v = edgeValue(r, edge) + (axis === "x" ? dx : dy);
  return setEdge(r, edge, snapValue(v, axis === "x" ? cand.x : cand.y).v, min);
}

/** The plan after dragging `target` by (dx, dy) metres from where it was in `start`. */
export function applyDrag(start: FloorPlan, target: DragTarget, dx: number, dy: number, cand: Candidates): FloorPlan {
  switch (target.t) {
    case "rectEdge":
    case "rectMove": {
      const room = start.rooms.find((r) => r.key === target.room);
      const r = room?.rects[target.i];
      if (!room || !r) return start;
      const next = dragRect(r, target.t === "rectEdge" ? target.edge : null, dx, dy, cand, MIN_ROOM_SIDE);
      return updateRoom(start, room.key, { rects: room.rects.map((q, j) => (j === target.i ? next : q)) });
    }
    case "wallEdge":
    case "wallMove": {
      const w = start.walls.find((x) => x.id === target.id);
      if (!w) return start;
      const rect = dragRect(w.rect, target.t === "wallEdge" ? target.edge : null, dx, dy, cand, 0.02);
      const next = setWallRect(w, rect);
      return next ? updateWall(start, next) : start;
    }
    case "fixtureEdge":
    case "fixtureMove": {
      const f = start.fixtures.find((x) => x.id === target.id);
      if (!f) return start;
      const rect = dragRect(f.rect, target.t === "fixtureEdge" ? target.edge : null, dx, dy, cand, 0.02);
      return { ...start, fixtures: start.fixtures.map((x) => (x.id === f.id ? { ...x, rect } : x)) };
    }
    case "openingMove":
    case "openingEnd": {
      const w = start.walls.find((x) => x.id === target.wallId);
      const o = w?.openings.find((x) => x.id === target.id);
      if (!w || !o) return start;
      const d = alongX(w.rect) ? dx : dy;
      const span = wallSpan(w);
      let pos: { from: number; to: number };
      if (target.t === "openingMove") pos = clampOpening(span, o.from + d, o.to - o.from);
      else if (target.end === "from") {
        const from = Math.max(span[0], Math.min(o.to - MIN_OPENING, Math.round((o.from + d) * 100) / 100));
        pos = { from: mm(from), to: o.to };
      } else {
        const to = Math.min(span[1], Math.max(o.from + MIN_OPENING, Math.round((o.to + d) * 100) / 100));
        pos = { from: o.from, to: mm(to) };
      }
      return updateWall(start, { ...w, openings: w.openings.map((x) => (x.id === o.id ? { ...x, ...pos } : x)) });
    }
  }
}
