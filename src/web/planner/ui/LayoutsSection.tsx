/** The Layouts tab: the room's saved layouts with thumbnails; save as new, use (= make active), rename, copy, overwrite, delete. */
import { useId, useMemo, useState } from "react";
import type { FloorPlan, Layout, Placement, Rect } from "../../../shared/plan.ts";
import { useCreateLayout, useDeleteLayout, useSaveLayout, useUpdateLayout } from "../api.ts";
import { Btn, ConfirmBtn, Empty, H2, IconBtn, inputCls, Note } from "./fields.tsx";
import { layoutThumb } from "./thumbnail.ts";

export function LayoutThumbnail({ plan, roomKey, placements, closedDoors }: { plan: FloorPlan; roomKey: string; placements: readonly Placement[]; closedDoors: readonly string[] }) {
  const t = useMemo(() => layoutThumb(plan, roomKey, placements, closedDoors), [plan, roomKey, placements, closedDoors]);
  return (
    <svg viewBox={t.viewBox} className="block h-auto w-full" aria-hidden="true">
      {/* Walls: an outline under the floor, so the lines between a room's rectangles don't show. */}
      {t.rects.map((r, i) => (
        <ThumbRect key={`w${i}`} rect={r} fill="none" stroke="var(--plan-wall)" strokeWidth={0.16} />
      ))}
      {t.rects.map((r, i) => (
        <ThumbRect key={`r${i}`} rect={r} fill={t.floor} stroke={t.floor} strokeWidth={0.04} />
      ))}
      {t.slope.map((r, i) => (
        <ThumbRect key={`s${i}`} rect={r} fill="var(--plan-wall)" opacity={0.08} />
      ))}
      {t.doors.map((d, i) => (
        <line key={`d${i}`} x1={d[0]} y1={d[1]} x2={d[2]} y2={d[3]} stroke={t.floor} strokeWidth={0.14} />
      ))}
      {t.fixtures.map((r, i) => (
        <ThumbRect key={`f${i}`} rect={r} fill="var(--plan-fixture)" opacity={0.6} />
      ))}
      {t.pieces.map((p) => (
        <g key={p.id}>
          <polygon points={p.points} fill={p.fill} stroke="var(--plan-wall)" strokeWidth={0.03} opacity={p.opacity} />
          {p.pillow && <polygon points={p.pillow} fill={PILLOW} />}
        </g>
      ))}
    </svg>
  );
}

/** Bedding, like the pieces' own colours: the same in light and dark mode. */
const PILLOW = "#ddd6c8";

const ThumbRect = ({ rect: r, ...rest }: { rect: Rect } & React.SVGProps<SVGRectElement>) => (
  <rect x={r[0]} y={r[1]} width={r[2] - r[0]} height={r[3] - r[1]} {...rest} />
);

export interface LayoutsSectionProps {
  roomId: number;
  plan: FloorPlan;
  roomKey: string;
  layouts: Layout[];
  activeId: number | undefined;
  /** The current (working) placements and doors. */
  placements: Placement[];
  closedDoors: string[];
  /** Saves pending changes of the active layout first. */
  flush: () => Promise<void>;
}

export function LayoutsSection({ roomId, plan, roomKey, layouts, activeId, placements, closedDoors, flush }: LayoutsSectionProps) {
  const [name, setName] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const create = useCreateLayout();
  const update = useUpdateLayout();
  const del = useDeleteLayout();
  const save = useSaveLayout();
  const busy = create.isPending || update.isPending || del.isPending || save.isPending;

  /** The card whose further actions are open. */
  const [more, setMore] = useState<number | null>(null);
  const moreId = useId();
  // Oldest first, whatever order the server sends: cards don't jump when one is edited or used.
  const list = useMemo(() => [...layouts].sort((a, b) => a.id - b.id), [layouts]);

  const run = async (fn: () => Promise<unknown>) => {
    setErr(null);
    try {
      await fn();
    } catch {
      setErr("That didn't work. Check your connection and try again.");
    }
  };

  const saveAsNew = () =>
    run(async () => {
      await flush();
      const n = name.trim() || `Layout ${layouts.length + 1}`;
      const l = await create.mutateAsync({ roomId, name: n.slice(0, 60), placements, closedDoors });
      await update.mutateAsync({ id: l.id, isActive: true });
      setName("");
    });

  return (
    <>
      <H2>My layouts</H2>
      {err && (
        <p role="alert" className="mt-1.5 text-sm text-[var(--danger)]">
          {err}
        </p>
      )}
      {list.length === 0 ? (
        <div className="mt-3">
          <Empty>No saved layouts yet. Your first change creates “My layout”.</Empty>
        </div>
      ) : (
        <ul className="mt-3 mb-4 grid grid-cols-2 items-start gap-2">
          {list.map((l) => {
            const active = l.id === activeId;
            const open = more === l.id;
            const act = (fn: () => Promise<unknown>) =>
              run(async () => {
                await fn();
                setMore(null);
              });
            return (
              <li
                key={l.id}
                aria-current={active ? "true" : undefined}
                className={`relative flex min-w-0 flex-col gap-1 rounded-lg border bg-[var(--surface)] p-1.5 ${active ? "border-[var(--accent)] ring-1 ring-[var(--accent)]" : "border-[var(--line)]"}`}
              >
                <LayoutThumbnail plan={plan} roomKey={roomKey} placements={active ? placements : l.placements} closedDoors={active ? closedDoors : l.closedDoors} />
                {active && <span className="absolute top-2 right-2 rounded-full bg-[var(--accent-fill)] px-2 py-0.5 text-xs font-medium text-white">Active</span>}
                <RenameField layout={l} onRename={(n) => run(() => update.mutateAsync({ id: l.id, name: n }))} />
                <small className="px-1 text-xs text-[var(--muted)]">
                  {pieces((active ? placements : l.placements).length)} · {savedOn(l.updatedAt)}
                </small>
                <div className="flex items-center gap-1.5">
                  {active ? (
                    <span className="min-w-0 flex-1 px-1 text-xs text-[var(--muted)]">Saves itself</span>
                  ) : (
                    <Btn
                      variant="primary"
                      className="min-w-0 flex-1"
                      aria-label={`Use ${l.name}`}
                      disabled={busy}
                      onClick={() =>
                        act(async () => {
                          await flush();
                          await update.mutateAsync({ id: l.id, isActive: true });
                        })
                      }
                    >
                      Use
                    </Btn>
                  )}
                  <IconBtn label={`More for ${l.name}`} aria-expanded={open} aria-controls={open ? `${moreId}-${l.id}` : undefined} onClick={() => setMore(open ? null : l.id)}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <circle cx="5" cy="12" r="1.8" />
                      <circle cx="12" cy="12" r="1.8" />
                      <circle cx="19" cy="12" r="1.8" />
                    </svg>
                  </IconBtn>
                </div>
                {open && (
                  <div id={`${moreId}-${l.id}`} role="group" aria-label={`Actions for ${l.name}`} className="flex flex-col gap-1.5">
                    <Btn
                      disabled={busy}
                      onClick={() =>
                        act(async () => {
                          if (active) await flush();
                          await create.mutateAsync({ roomId, name: `${l.name} (copy)`.slice(0, 60), copyFrom: l.id });
                        })
                      }
                    >
                      Copy
                    </Btn>
                    {!active && (
                      <ConfirmBtn
                        variant="default"
                        confirmLabel="Overwrite?"
                        disabled={busy}
                        title="Replace it with the room as it is now"
                        onConfirm={() => act(() => save.mutateAsync({ id: l.id, placements, closedDoors, version: l.version }))}
                      >
                        Overwrite
                      </ConfirmBtn>
                    )}
                    <ConfirmBtn confirmLabel="Delete?" disabled={busy} onConfirm={() => act(() => del.mutateAsync({ id: l.id, roomId }))}>
                      Delete
                    </ConfirmBtn>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <Note>Save the room as it is now to compare ideas. Everyone in the flat sees these layouts.</Note>
      <div className="flex items-end gap-1.5">
        <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-[var(--muted)]">
          Name
          <input className={inputCls} value={name} maxLength={60} placeholder="e.g. Desk first" onChange={(e) => setName(e.target.value)} />
        </label>
        <Btn variant="primary" className="shrink-0 whitespace-nowrap" onClick={saveAsNew} disabled={busy}>
          Save as new
        </Btn>
      </div>
    </>
  );
}

const savedOn = (at: string) => new Date(at.replace(" ", "T") + (at.endsWith("Z") ? "" : "Z")).toLocaleDateString();
const pieces = (n: number) => `${n} ${n === 1 ? "piece" : "pieces"}`;

function RenameField({ layout, onRename }: { layout: Layout; onRename: (name: string) => void }) {
  const [v, setV] = useState(layout.name);
  const [prev, setPrev] = useState(layout.name);
  if (prev !== layout.name) {
    setPrev(layout.name);
    setV(layout.name);
  }
  return (
    <input
      aria-label={`Name of layout ${layout.name}`}
      title={layout.name}
      className="min-h-11 w-full min-w-0 rounded-lg border border-transparent bg-transparent px-1 text-base font-medium text-ellipsis text-[var(--fg)] md:text-sm hover:border-[var(--line)] focus:border-[var(--field-border)] focus:bg-[var(--bg)]"
      value={v}
      maxLength={60}
      onChange={(e) => setV(e.target.value)}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      onBlur={() => {
        const n = v.trim();
        if (n && n !== layout.name) onRename(n);
        else setV(layout.name);
      }}
    />
  );
}
