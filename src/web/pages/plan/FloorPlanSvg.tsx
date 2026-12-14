import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Link } from "wouter";
import type { FloorPlan, PlanRoom, Rect, Wall } from "../../../shared/plan.ts";
import { boundsOf, doorSwing, roomArea } from "../../planner/geometry.ts";
import { formatArea } from "../../format.ts";
import { fitRoomLabel, LINE } from "./roomLabel.ts";

export interface RoomLabel {
  /** App room name, else the plan label, else the key. */
  name: string;
  /** Owner name, "Shared", or null for spaces that aren't app rooms. */
  owner: string | null;
}

const PAD = 0.3;

/** The wall's pieces left after cutting out its doors, as rectangles. */
function wallSegments(w: Wall): Rect[] {
  const [x0, y0, x1, y1] = w.rect;
  const alongX = x1 - x0 >= y1 - y0;
  const [a0, a1] = alongX ? [x0, x1] : [y0, y1];
  const cuts = w.openings
    .filter((o) => o.kind === "door")
    .map((o) => [Math.max(a0, o.from), Math.min(a1, o.to)] as const)
    .filter(([f, t]) => t > f)
    .sort((p, q) => p[0] - q[0]);
  const out: Rect[] = [];
  let at = a0;
  for (const [f, t] of cuts) {
    if (f > at) out.push(alongX ? [at, y0, f, y1] : [x0, at, x1, f]);
    at = Math.max(at, t);
  }
  if (a1 > at) out.push(alongX ? [at, y0, a1, y1] : [x0, at, x1, a1]);
  return out;
}

function windowRect(w: Wall, from: number, to: number): Rect {
  const [x0, y0, x1, y1] = w.rect;
  return x1 - x0 >= y1 - y0 ? [Math.max(x0, from), y0, Math.min(x1, to), y1] : [x0, Math.max(y0, from), x1, Math.min(y1, to)];
}

function doorPath(w: Wall, o: Extract<Wall["openings"][number], { kind: "door" }>): string {
  const s = doorSwing(w, o, false);
  const [hx, hy] = s.hinge;
  const ox = hx + s.openDir[0] * s.width, oy = hy + s.openDir[1] * s.width;
  const cx = hx + s.closedDir[0] * s.width, cy = hy + s.closedDir[1] * s.width;
  const cross = s.openDir[0] * s.closedDir[1] - s.openDir[1] * s.closedDir[0];
  return `M${hx} ${hy}L${ox} ${oy}A${s.width} ${s.width} 0 0 ${cross > 0 ? 1 : 0} ${cx} ${cy}`;
}

/** The square a door's leaf sweeps over. */
function swingRect(w: Wall, o: Extract<Wall["openings"][number], { kind: "door" }>): Rect {
  const s = doorSwing(w, o, false);
  const [hx, hy] = s.hinge;
  const x = hx + (s.openDir[0] + s.closedDir[0]) * s.width, y = hy + (s.openDir[1] + s.closedDir[1]) * s.width;
  return [Math.min(hx, x), Math.min(hy, y), Math.max(hx, x), Math.max(hy, y)];
}

/** Width of the element in CSS px (0 until measured; jsdom has no ResizeObserver). */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

const SvgRect = ({ rect: r, ...rest }: { rect: Rect } & React.SVGProps<SVGRectElement>) => (
  <rect x={r[0]} y={r[1]} width={r[2] - r[0]} height={r[3] - r[1]} {...rest} />
);

/**
 * The floor seen from above, drawn in metres (viewBox) and scaled to the container's width; from 768px also to the
 * window's height (`--plan-chrome` is what else is on screen), so the whole floor shows without scrolling. Rooms
 * with an app room are links to their planner.
 */
export default function FloorPlanSvg({ plan, labels }: { plan: FloorPlan; labels: (r: PlanRoom) => RoomLabel }) {
  const [ref, width] = useWidth();
  const blocked = useMemo(
    () => ({
      obstacles: [...plan.fixtures.filter((f) => f.kind !== "light").map((f) => f.rect), ...plan.walls.map((w) => w.rect)],
      swings: plan.walls.flatMap((w) => w.openings.flatMap((o) => (o.kind === "door" ? [swingRect(w, o)] : []))),
    }),
    [plan],
  );
  const all = [...plan.rooms.flatMap((r) => r.rects), ...plan.walls.map((w) => w.rect)];
  if (!all.length) return null;
  const b = boundsOf(all);
  const vb = [b[0] - PAD, b[1] - PAD, b[2] - b[0] + 2 * PAD, b[3] - b[1] + 2 * PAD];
  // CSS px per metre; before the first measurement assume a phone.
  const k = (width || 360) / vb[2];
  const px = (n: number) => n / k;

  return (
    <div
      ref={ref}
      className="mx-auto w-full md:max-w-[calc(max(20rem,100dvh-var(--plan-chrome,12.5rem))*var(--plan-aspect))]"
      style={{ "--plan-aspect": (vb[2] / vb[3]).toFixed(4) } as CSSProperties}
    >
      <svg
        viewBox={vb.join(" ")}
        className="block h-auto w-full select-none"
        role="group"
        aria-label="Floor plan"
        style={{ fontFamily: "inherit" }}
      >
        {plan.rooms.map((r) => {
          const fill = `var(--plan-${r.finish})`;
          const shapes = r.rects.map((rect, i) => <SvgRect key={i} rect={rect} fill={fill} />);
          if (r.roomId == null) return <g key={r.key}>{shapes}</g>;
          return (
            <Link key={r.key} href={`/plan/room/${r.roomId}`} aria-label={`Open ${labels(r).name}`} className="plan-room">
              {shapes}
            </Link>
          );
        })}
        <g pointerEvents="none">
          {plan.fixtures
            .filter((f) => f.kind !== "light")
            .map((f) => (
              <SvgRect
                key={f.id}
                rect={f.rect}
                fill={f.kind === "skylight" ? "none" : "var(--plan-fixture)"}
                fillOpacity={0.22}
                stroke="var(--plan-fixture)"
                strokeOpacity={0.6}
                strokeWidth={px(0.75)}
                strokeDasharray={f.kind === "skylight" || f.z0 > 0.5 ? `${px(3)} ${px(2)}` : undefined}
              />
            ))}
          {plan.walls.flatMap((w) => wallSegments(w).map((s, i) => <SvgRect key={`${w.id}-${i}`} rect={s} fill="var(--plan-wall)" />))}
          {plan.walls.flatMap((w) =>
            w.openings.map((o) =>
              o.kind === "window" ? (
                <SvgRect key={o.id} rect={windowRect(w, o.from, o.to)} fill="var(--plan-window)" stroke="var(--plan-wall)" strokeWidth={px(0.75)} />
              ) : (
                <path key={o.id} d={doorPath(w, o)} fill="none" stroke="var(--plan-wall)" strokeOpacity={0.7} strokeWidth={px(1)} />
              ),
            ),
          )}
          {plan.rooms.map((r) => {
            const { name, owner } = labels(r);
            const size = formatArea(roomArea(plan, r.key));
            const base = Math.max(px(12), Math.min(0.26, px(15)));
            const detailSize = Math.max(px(10), Math.min(0.2, px(12)));
            const fit = fitRoomLabel({
              name,
              details: owner ? [`${owner} · ${size}`, size] : [size],
              rects: r.rects,
              obstacles: blocked.obstacles,
              avoid: blocked.swings,
              sizes: [base, px(11), px(10)],
              detailSize,
            });
            // Drawn in CSS px and scaled down to metres: at font sizes below 1 the browser spaces the letters too far apart.
            const nameSize = fit.size * k, smallSize = detailSize * k;
            const top = -(fit.lines.length * nameSize + (fit.detail ? smallSize : 0)) * LINE / 2;
            return (
              <text key={r.key} textAnchor="middle" fill="var(--fg)" transform={`translate(${fit.x} ${fit.y}) scale(${1 / k})${fit.turned ? " rotate(-90)" : ""}`}>
                {fit.lines.map((line, i) => (
                  <tspan key={i} x={0} y={top + (i * LINE + 0.92) * nameSize} fontSize={nameSize} fontWeight={600}>
                    {i < fit.lines.length - 1 ? `${line} ` : line}
                  </tspan>
                ))}
                {fit.detail && (
                  <tspan x={0} y={top + fit.lines.length * LINE * nameSize + smallSize * 0.92} fontSize={smallSize} fill="var(--muted)">{fit.detail}</tspan>
                )}
              </text>
            );
          })}
        </g>
      </svg>
    </div>
  );
}
