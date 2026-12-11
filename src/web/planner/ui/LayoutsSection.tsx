/** My layouts: the room's saved layouts with thumbnails; save as new, load (= make active), rename, copy, overwrite, delete. */
import { useMemo, useState } from "react";
import type { FloorPlan, Layout, Placement } from "../../../shared/plan.ts";
import { useCreateLayout, useDeleteLayout, useSaveLayout, useUpdateLayout } from "../api.ts";
import { Btn, ConfirmBtn, Empty, H2, inputCls, Note } from "./fields.tsx";
import { layoutThumb } from "./thumbnail.ts";

export function LayoutThumbnail({ plan, roomKey, placements, closedDoors }: { plan: FloorPlan; roomKey: string; placements: readonly Placement[]; closedDoors: readonly string[] }) {
  const t = useMemo(() => layoutThumb(plan, roomKey, placements, closedDoors), [plan, roomKey, placements, closedDoors]);
  return (
    <svg viewBox={t.viewBox} className="block h-auto w-full rounded-md bg-white" aria-hidden="true">
      {t.rects.map((r, i) => (
        <rect key={`r${i}`} x={r[0]} y={r[1]} width={r[2] - r[0]} height={r[3] - r[1]} fill="#f1e2c8" />
      ))}
      {t.rects.map((r, i) => (
        <rect key={`o${i}`} x={r[0]} y={r[1]} width={r[2] - r[0]} height={r[3] - r[1]} fill="none" stroke="#151515" strokeWidth={0.04} />
      ))}
      {t.slope.map((r, i) => (
        <rect key={`s${i}`} x={r[0]} y={r[1]} width={r[2] - r[0]} height={r[3] - r[1]} fill="#6b5a00" opacity={0.08} />
      ))}
      {t.fixtures.map((f, i) => (
        <rect key={`f${i}`} x={f.rect[0]} y={f.rect[1]} width={f.rect[2] - f.rect[0]} height={f.rect[3] - f.rect[1]} fill={f.fill} />
      ))}
      {t.pieces.map((p) => (
        <g key={p.id}>
          <polygon points={p.points} fill={p.fill} stroke="#151515" strokeWidth={0.025} opacity={p.opacity} />
          {p.pillow && <polygon points={p.pillow} fill="#ddd6c8" />}
        </g>
      ))}
      {t.doors.map((d, i) => (
        <line key={`d${i}`} x1={d[0]} y1={d[1]} x2={d[2]} y2={d[3]} stroke="#ffcf00" strokeWidth={0.14} />
      ))}
    </svg>
  );
}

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
      <Note>Save the room as it is now (furniture and doors) to come back to it or compare ideas. Everyone in the flat sees these layouts. The active one saves itself.</Note>
      <div className="flex items-end gap-2">
        <label className="flex flex-[2] flex-col gap-1 text-xs text-[var(--muted)]">
          Name
          <input className={inputCls} value={name} maxLength={60} placeholder="e.g. Bed by the window" onChange={(e) => setName(e.target.value)} />
        </label>
        <Btn variant="primary" onClick={saveAsNew} disabled={busy}>
          Save as new
        </Btn>
      </div>
      {err && (
        <p role="alert" className="mt-1 text-[13px] text-[var(--danger)]">
          {err}
        </p>
      )}
      {layouts.length === 0 ? (
        <div className="mt-2.5">
          <Empty>No saved layouts yet. Your first change creates “My layout”.</Empty>
        </div>
      ) : (
        <ul className="mt-2.5 mb-3.5 grid grid-cols-2 gap-2">
          {layouts.map((l) => {
            const active = l.id === activeId;
            return (
              <li key={l.id} className={`relative flex flex-col gap-1 rounded-xl p-1.5 ${active ? "border-2 border-[var(--fg)]" : "border border-[var(--line)]"}`}>
                <LayoutThumbnail plan={plan} roomKey={roomKey} placements={active ? placements : l.placements} closedDoors={active ? closedDoors : l.closedDoors} />
                {active && <em className="absolute top-2.5 right-2.5 rounded bg-[#ffe600] px-1.5 text-[11px] font-bold text-[#151515] not-italic">active</em>}
                <RenameField layout={l} onRename={(n) => run(() => update.mutateAsync({ id: l.id, name: n }))} />
                <small className="px-1 text-[11.5px] text-[var(--muted)]">
                  {pieces((active ? placements : l.placements).length)} · {new Date(l.updatedAt.replace(" ", "T") + (l.updatedAt.endsWith("Z") ? "" : "Z")).toLocaleDateString()}
                </small>
                <div className="flex flex-wrap gap-1">
                  {!active && (
                    <Btn
                      variant="primary"
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          await flush();
                          await update.mutateAsync({ id: l.id, isActive: true });
                        })
                      }
                    >
                      Load
                    </Btn>
                  )}
                  {!active && (
                    <ConfirmBtn
                      variant="default"
                      confirmLabel="Overwrite?"
                      disabled={busy}
                      aria-label={`Overwrite ${l.name} with the current room`}
                      onConfirm={() => run(() => save.mutateAsync({ id: l.id, placements, closedDoors, version: l.version }))}
                    >
                      Overwrite
                    </ConfirmBtn>
                  )}
                  <Btn
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        if (active) await flush();
                        await create.mutateAsync({ roomId, name: `${l.name} (copy)`.slice(0, 60), copyFrom: l.id });
                      })
                    }
                  >
                    Copy
                  </Btn>
                  <ConfirmBtn confirmLabel="Delete?" disabled={busy} aria-label={`Delete layout ${l.name}`} onConfirm={() => run(() => del.mutateAsync({ id: l.id, roomId }))}>
                    ×
                  </ConfirmBtn>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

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
      className="min-h-11 rounded-md border border-transparent bg-transparent px-1.5 text-sm font-semibold text-[var(--fg)] hover:border-[var(--line)] focus:border-[var(--field-border)] focus:bg-[var(--bg)]"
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
