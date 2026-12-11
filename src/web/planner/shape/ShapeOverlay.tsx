/**
 * The shape editor's drawing layer over the plan view: the room's rectangles, walls, doors, windows and fixtures
 * as an SVG that follows the plan camera, with touch-sized drag handles (44 px) for the selection. Taps on the
 * canvas select things; dragging empty space still pans the view.
 */
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { FloorPlan, Rect } from "../../../shared/plan.ts";
import { headroomLines, roomCeiling } from "../geometry/ceiling.ts";
import { boundsOf } from "../geometry/rect.ts";
import type { PlannerController } from "../scene/controller.ts";
import type { PlanView } from "../scene/shapeEditLayer.ts";
import { applyDrag, dragCandidates, type Candidates, type DragTarget } from "./drag.ts";
import { alongX, doorArc, hitFixture, hitOpening, hitRect, hitWall, roomFixtures, roomWalls, type Edge } from "./geom.ts";
import type { ShapeSel } from "./useShapeEditor.ts";

/** Headroom lines drawn while editing (the plan: 1.50 / 2.00 / 2.20 m). */
const HEADROOM = [1.5, 2.0, 2.2];
const HIT = 22; // px: 44 px handle targets
const DOT = 7;
const ACCENT = "#e8590c";
const WALL = "#5b5b57";

export interface ShapeOverlayProps {
  ctrl: PlannerController;
  plan: FloorPlan;
  roomKey: string;
  sel: ShapeSel;
  onSelect: (s: ShapeSel) => void;
  /** Called once when a drag starts (remember the plan for undo)… */
  onDragStart: () => void;
  /** …and for every move with the new plan. */
  onDrag: (plan: FloorPlan) => void;
}

interface DragState {
  target: DragTarget;
  start: FloorPlan;
  cand: Candidates;
  x: number;
  y: number;
  pointer: number;
  moved: boolean;
}

export function ShapeOverlay({ ctrl, plan, roomKey, sel, onSelect, onDrag, onDragStart }: ShapeOverlayProps) {
  const [view, setView] = useState<PlanView | null>(() => ctrl.planView());
  useEffect(() => {
    const update = () =>
      setView((o) => {
        const v = ctrl.planView();
        if (o && v && o.sx === v.sx && o.sy === v.sy && o.tx === v.tx && o.ty === v.ty) return o;
        return v;
      });
    update();
    return ctrl.on("view", update);
  }, [ctrl]);

  const room = plan.rooms.find((r) => r.key === roomKey);
  const walls = useMemo(() => (room ? roomWalls(plan, roomKey) : []), [plan, roomKey, room]);
  const fixtures = useMemo(() => (room ? roomFixtures(plan, roomKey) : []), [plan, roomKey, room]);

  // Latest values for the canvas listeners.
  const latest = useRef({ view, plan, walls, fixtures, room, onSelect });
  useEffect(() => {
    latest.current = { view, plan, walls, fixtures, room, onSelect };
  });

  /* ---- taps on the canvas select ---- */
  useEffect(() => {
    const cv = ctrl.canvas;
    let down: { x: number; y: number; id: number } | null = null;
    const onDown = (e: PointerEvent) => {
      down = { x: e.clientX, y: e.clientY, id: e.pointerId };
    };
    const onUp = (e: PointerEvent) => {
      if (!down || down.id !== e.pointerId) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      const L = latest.current;
      if (moved > 6 || !L.view || !L.room) return;
      const b = cv.getBoundingClientRect();
      const x = (e.clientX - b.left - L.view.tx) / L.view.sx;
      const y = (e.clientY - b.top - L.view.ty) / L.view.sy;
      const px = 1 / L.view.sx;
      const o = hitOpening(L.walls, x, y, 12 * px);
      if (o) return L.onSelect({ t: "opening", wallId: o.wall.id, id: o.opening.id });
      const f = hitFixture(L.fixtures, x, y, 8 * px);
      if (f) return L.onSelect({ t: "fixture", id: f.id });
      const w = hitWall(L.walls, x, y, 8 * px);
      if (w) return L.onSelect({ t: "wall", id: w.id });
      const i = hitRect(L.room.rects, x, y);
      L.onSelect(i >= 0 ? { t: "rect", i } : null);
    };
    cv.addEventListener("pointerdown", onDown);
    cv.addEventListener("pointerup", onUp);
    return () => {
      cv.removeEventListener("pointerdown", onDown);
      cv.removeEventListener("pointerup", onUp);
    };
  }, [ctrl]);

  /* ---- drags on handles ---- */
  const drag = useRef<DragState | null>(null);
  const toPlan = (e: ReactPointerEvent): [number, number] | null => {
    if (!view) return null;
    const b = ctrl.canvas.getBoundingClientRect();
    return [(e.clientX - b.left - view.tx) / view.sx, (e.clientY - b.top - view.ty) / view.sy];
  };
  const startDrag = (target: DragTarget) => (e: ReactPointerEvent<SVGElement>) => {
    if (e.button !== 0) return;
    const p = toPlan(e);
    if (!p) return;
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { target, start: plan, cand: dragCandidates(plan, target), x: p[0], y: p[1], pointer: e.pointerId, moved: false };
  };
  const moveDrag = (e: ReactPointerEvent<SVGElement>) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    const p = toPlan(e);
    if (!p) return;
    const next = applyDrag(d.start, d.target, p[0] - d.x, p[1] - d.y, d.cand);
    if (!d.moved) {
      if (next === d.start || JSON.stringify(next) === JSON.stringify(d.start)) return;
      d.moved = true;
      onDragStart();
    }
    onDrag(next);
  };
  const endDrag = (e: ReactPointerEvent<SVGElement>) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    drag.current = null;
    const el = e.currentTarget as Element;
    if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
  };
  const dragProps = (target: DragTarget, cursor = "grab") => ({
    onPointerDown: startDrag(target),
    onPointerMove: moveDrag,
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
    style: { pointerEvents: "visiblePainted" as const, touchAction: "none", cursor },
  });

  if (!view || !room) return null;
  const s = view.sx;
  const px = (n: number) => n / s;

  /** Round handle at (x, y) with a 44 px target. */
  const handle = (key: string, x: number, y: number, target: DragTarget, label: string, cursor = "grab") => (
    <g key={key} {...dragProps(target, cursor)} role="presentation" aria-label={label}>
      <circle cx={x} cy={y} r={px(HIT)} fill="transparent" />
      <circle cx={x} cy={y} r={px(DOT)} fill="#fff" stroke={ACCENT} strokeWidth={px(2.5)} />
    </g>
  );

  /**
   * Edge handles pushed out from the rect by 22 px, so small things (a post) stay grabbable; the body (drawn on
   * top, grown by 8 px) wins where they overlap.
   */
  const edgeHandles = (r: Rect, key: string, mk: (e: Edge) => DragTarget, only?: Edge[]) => {
    const off = px(22);
    const cx = (r[0] + r[2]) / 2;
    const cy = (r[1] + r[3]) / 2;
    const all: [Edge, number, number, string][] = [
      ["w", r[0] - off, cy, "ew-resize"],
      ["e", r[2] + off, cy, "ew-resize"],
      ["n", cx, r[1] - off, "ns-resize"],
      ["s", cx, r[3] + off, "ns-resize"],
    ];
    return all.filter(([e]) => !only || only.includes(e)).map(([e, x, y, c]) => handle(`${key}-${e}`, x, y, mk(e), `Drag the ${e} edge`, c));
  };

  const selRect = sel?.t === "rect" ? room.rects[sel.i] : undefined;
  const selWall = sel?.t === "wall" ? plan.walls.find((w) => w.id === sel.id) : undefined;
  const selFix = sel?.t === "fixture" ? plan.fixtures.find((f) => f.id === sel.id) : undefined;
  const selOpWall = sel?.t === "opening" ? plan.walls.find((w) => w.id === sel.wallId) : undefined;
  const selOp = sel?.t === "opening" ? selOpWall?.openings.find((o) => o.id === sel.id) : undefined;

  const b = boundsOf(room.rects);
  const ceiling = roomCeiling(plan, roomKey);
  const lines = headroomLines(ceiling, HEADROOM, b[1], b[3]);

  const rectEl = (r: Rect, props: Record<string, unknown>) => <rect x={r[0]} y={r[1]} width={r[2] - r[0]} height={r[3] - r[1]} vectorEffect="non-scaling-stroke" {...props} />;

  const openingSeg = (w: (typeof walls)[number], o: (typeof w.openings)[number]) => {
    const ax = alongX(w.rect);
    const mid = ax ? (w.rect[1] + w.rect[3]) / 2 : (w.rect[0] + w.rect[2]) / 2;
    return ax ? { x1: o.from, y1: mid, x2: o.to, y2: mid } : { x1: mid, y1: o.from, x2: mid, y2: o.to };
  };

  return (
    <svg className="pointer-events-none absolute inset-0 size-full" aria-hidden="true">
      <g transform={`matrix(${view.sx} 0 0 ${view.sy} ${view.tx} ${view.ty})`}>
        {/* headroom lines */}
        {lines.map((l) => (
          <g key={`${l.side}-${l.h}`}>
            <line x1={b[0]} x2={b[2]} y1={l.y} y2={l.y} stroke="#b39500" strokeWidth={px(1.5)} strokeDasharray={`${px(6)} ${px(4)}`} />
            <text x={b[2] - px(4)} y={l.y - px(3)} fontSize={px(11)} textAnchor="end" fill="#7a6600" stroke="#fff" strokeWidth={px(3)} paintOrder="stroke">
              {l.h.toFixed(2)} m
            </text>
          </g>
        ))}

        {/* room rectangles */}
        {room.rects.map((r, i) => (
          <g key={`r${i}`}>
            {rectEl(r, {
              fill: ACCENT,
              fillOpacity: sel?.t === "rect" && sel.i === i ? 0.12 : 0.04,
              stroke: ACCENT,
              strokeWidth: sel?.t === "rect" && sel.i === i ? 2.5 : 1.25,
              strokeDasharray: sel?.t === "rect" && sel.i === i ? undefined : "5 4",
            })}
          </g>
        ))}

        {/* walls */}
        {walls.map((w) => rectEl(w.rect, { key: w.id, fill: w.id === selWall?.id ? ACCENT : "none", fillOpacity: 0.35, stroke: w.id === selWall?.id ? ACCENT : WALL, strokeWidth: w.id === selWall?.id ? 2 : 1, strokeOpacity: 0.7 }))}

        {/* openings */}
        {walls.flatMap((w) =>
          w.openings.map((o) => {
            const isSel = o.id === selOp?.id;
            return (
              <line
                key={o.id}
                {...openingSeg(w, o)}
                stroke={o.kind === "door" ? "#8a5a2b" : "#1c7ed6"}
                strokeWidth={px(isSel ? 9 : 5)}
                strokeLinecap="round"
                strokeOpacity={isSel ? 1 : 0.75}
              />
            );
          }),
        )}

        {/* fixtures */}
        {fixtures.map((f) =>
          rectEl(f.rect, {
            key: f.id,
            fill: f.id === selFix?.id ? ACCENT : "#7048e8",
            fillOpacity: f.id === selFix?.id ? 0.3 : 0.08,
            stroke: f.id === selFix?.id ? ACCENT : "#7048e8",
            strokeWidth: f.id === selFix?.id ? 2 : 1,
            strokeDasharray: f.solid ? undefined : "3 3",
          }),
        )}

        {/* selection handles */}
        {selRect && sel?.t === "rect" && (
          <>
            {edgeHandles(selRect, `rect${sel.i}`, (edge) => ({ t: "rectEdge", room: roomKey, i: sel.i, edge }))}
            {room.rects.length > 1 && handle("rect-move", (selRect[0] + selRect[2]) / 2, (selRect[1] + selRect[3]) / 2, { t: "rectMove", room: roomKey, i: sel.i }, "Move the rectangle", "move")}
          </>
        )}
        {selWall && (
          <>
            {edgeHandles(selWall.rect, selWall.id, (edge) => ({ t: "wallEdge", id: selWall.id, edge }), alongX(selWall.rect) ? ["w", "e"] : ["n", "s"])}
            <rect x={selWall.rect[0]} y={selWall.rect[1]} width={selWall.rect[2] - selWall.rect[0]} height={selWall.rect[3] - selWall.rect[1]} fill="transparent" stroke="transparent" strokeWidth={px(20)} {...dragProps({ t: "wallMove", id: selWall.id }, "move")} />
          </>
        )}
        {selFix && (
          <>
            {edgeHandles(selFix.rect, selFix.id, (edge) => ({ t: "fixtureEdge", id: selFix.id, edge }))}
            <rect x={selFix.rect[0]} y={selFix.rect[1]} width={selFix.rect[2] - selFix.rect[0]} height={selFix.rect[3] - selFix.rect[1]} fill="transparent" stroke="transparent" strokeWidth={px(16)} {...dragProps({ t: "fixtureMove", id: selFix.id }, "move")} />
          </>
        )}
        {selOp && selOpWall && (() => {
          const seg = openingSeg(selOpWall, selOp);
          const ax = alongX(selOpWall.rect);
          const arc = selOp.kind === "door" ? doorArc(selOpWall, selOp) : null;
          const move: DragTarget = { t: "openingMove", wallId: selOpWall.id, id: selOp.id };
          return (
            <>
              {arc && (
                <path
                  d={`M ${arc.hinge[0] + arc.closed[0] * arc.r} ${arc.hinge[1] + arc.closed[1] * arc.r} A ${arc.r} ${arc.r} 0 0 ${sweep(arc.closed, arc.open)} ${arc.hinge[0] + arc.open[0] * arc.r} ${arc.hinge[1] + arc.open[1] * arc.r} L ${arc.hinge[0]} ${arc.hinge[1]} Z`}
                  fill={ACCENT}
                  fillOpacity={0.12}
                  stroke={ACCENT}
                  strokeWidth={px(1.5)}
                  strokeDasharray={`${px(5)} ${px(3)}`}
                />
              )}
              <line {...seg} stroke="transparent" strokeWidth={px(HIT * 2)} {...dragProps(move, ax ? "ew-resize" : "ns-resize")} />
              {handle("op-from", seg.x1 - (ax ? px(HIT) : 0), seg.y1 - (ax ? 0 : px(HIT)), { t: "openingEnd", wallId: selOpWall.id, id: selOp.id, end: "from" }, "Drag the start", ax ? "ew-resize" : "ns-resize")}
              {handle("op-to", seg.x2 + (ax ? px(HIT) : 0), seg.y2 + (ax ? 0 : px(HIT)), { t: "openingEnd", wallId: selOpWall.id, id: selOp.id, end: "to" }, "Drag the end", ax ? "ew-resize" : "ns-resize")}
            </>
          );
        })()}
      </g>
    </svg>
  );
}

/** SVG arc sweep flag from the closed to the open leaf direction (y grows downwards on screen). */
function sweep(a: [number, number], b: [number, number]): 0 | 1 {
  return a[0] * b[1] - a[1] * b[0] > 0 ? 1 : 0;
}
