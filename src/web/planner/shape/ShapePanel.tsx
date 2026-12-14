/**
 * The shape editor's panel (side panel, or phone bottom sheet): a header that stays put with cancel / undo / save and
 * whatever stands in the way of saving, then the selection's numbers, then folded lists to pick or add parts.
 * Numbers are centimetres; positions are relative to the room's north-west corner (x east, y south).
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { Ceiling, Fixture, FloorPlan, Opening, Rect, Wall } from "../../../shared/plan.ts";
import { Btn, Check, ConfirmBtn, Field, IconBtn, Note, inputCls } from "../ui/fields.tsx";
import {
  addFixture, addOpening, addRect, addWall, deleteSelection, editedCeiling, nudgeSelection, openingFromRel, openingStartRel, setCeiling,
  setFixture, setOpening, setOwnCeiling, setRect, setWall, switchCeilingType,
} from "./edits.ts";
import { ADDABLE_FIXTURES, alongX, FIXTURE_LABEL, MIN_OPENING, mm, roomFixtures, roomWalls, wallSpan, type FixtureKind } from "./geom.ts";
import type { ShapeEditor, ShapeSel } from "./useShapeEditor.ts";

const num = (s: string): number | null => {
  const v = parseFloat(s.replace(",", "."));
  return Number.isFinite(v) ? v : null;
};
const c1 = (m: number) => Math.round(m * 1000) / 10; // metres → cm with 1 decimal

export function ShapePanel({ editor, roomKey }: { editor: ShapeEditor; roomKey: string }) {
  const s = editor.session;
  const [warn, setWarn] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);

  // A new selection shows its numbers: back to the top when it was picked from a list further down.
  const selected = s?.sel;
  useEffect(() => {
    if (selected) scrollParent(root.current)?.scrollTo?.({ top: 0 });
  }, [selected]);

  // Keyboard: undo, delete, arrow nudges (1 cm, Shift 10 cm).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      const cur = editor.session;
      if (!cur) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        editor.undo();
        return;
      }
      if (!cur.sel || e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === "delete" || key === "backspace") {
        e.preventDefault();
        editor.change(deleteSelection(cur.draft, roomKey, cur.sel));
        editor.select(null);
        return;
      }
      const st = e.shiftKey ? 0.1 : 0.01;
      const mv = ({ arrowleft: [-st, 0], arrowright: [st, 0], arrowup: [0, -st], arrowdown: [0, st] } as Record<string, [number, number]>)[key];
      if (mv) {
        e.preventDefault();
        editor.change(nudgeSelection(cur.draft, roomKey, cur.sel, mv[0], mv[1]));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editor, roomKey]);

  if (!s) return null;
  const plan = s.draft;
  const room = plan.rooms.find((r) => r.key === roomKey);
  if (!room) return <Note>This room is no longer on the plan.</Note>;
  const origin = s.origin;
  const walls = roomWalls(plan, roomKey);
  const fixtures = roomFixtures(plan, roomKey);
  const sel = s.sel;

  const apply = (next: FloorPlan | null, newSel?: ShapeSel) => {
    if (!next) {
      setWarn("A wall with doors or windows can't turn: keep it longer than it is thick.");
      return;
    }
    setWarn(null);
    editor.change(next);
    if (newSel !== undefined) editor.select(newSel);
  };
  const pick = (x: { plan: FloorPlan; sel: ShapeSel }) => apply(x.plan, x.sel);

  return (
    <div ref={root} className="pb-7">
      <div className="sticky top-0 z-10 -mx-4 border-b border-[var(--line)] bg-[var(--surface)] px-4 py-2">
        <div className="flex items-center gap-1.5">
          <Btn onClick={() => (!editor.dirty || window.confirm("Discard your changes to the shape?")) && editor.cancel()}>Cancel</Btn>
          <h2 className="min-w-0 flex-1 truncate text-center text-sm font-semibold">Edit shape</h2>
          <IconBtn label="Undo" onClick={editor.undo} disabled={!s.undo.length}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 14 4 9l5-5" />
              <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
            </svg>
          </IconBtn>
          <Btn variant="primary" onClick={() => void editor.submit()} disabled={s.saving || !editor.dirty}>
            {s.saving ? "Saving…" : "Save"}
          </Btn>
        </div>
        {s.conflict && (
          <div role="alert" className="mt-2 text-sm">
            <p className="mb-1.5">Someone else saved the floor plan meanwhile.</p>
            <div className="flex gap-1.5">
              <Btn className="flex-1" onClick={editor.reload}>Discard mine</Btn>
              <Btn className="flex-1" variant="primary" onClick={editor.reapply}>Re-apply mine</Btn>
            </div>
          </div>
        )}
        {s.errors.length > 0 && (
          <div role="alert" className="mt-2 max-h-24 overflow-y-auto text-sm text-[var(--danger)]">
            <p className="font-medium">Can't save yet:</p>
            <ul className="list-disc pl-5 break-words">
              {s.errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </div>
        )}
        {warn && <p role="alert" className="mt-2 text-sm text-[var(--danger)]">{warn}</p>}
      </div>

      {s.notice && <p role="status" className="mt-3 rounded-lg border border-[var(--line)] p-3 text-sm">{s.notice}</p>}

      {!sel && <Note>Tap a part in the plan, or pick it below. Drag its round handles or type its numbers.</Note>}

      {sel?.t === "rect" && room.rects[sel.i] && (
        <Box title={`Rectangle ${sel.i + 1}`} onClose={() => editor.select(null)}>
          <RectFields key={sel.i} rect={room.rects[sel.i]!} origin={origin} onChange={(r) => apply(setRect(plan, roomKey, sel.i, r))} />
          <div className="mt-2 flex flex-wrap gap-1.5">
            <ConfirmBtn disabled={room.rects.length <= 1} confirmLabel="Tap again to remove" onConfirm={() => apply(deleteSelection(plan, roomKey, sel), null)}>
              Remove rectangle
            </ConfirmBtn>
          </div>
          {room.rects.length <= 1 && <Note>A room needs at least one rectangle.</Note>}
        </Box>
      )}

      {sel?.t === "wall" && (() => {
        const w = plan.walls.find((x) => x.id === sel.id);
        if (!w) return null;
        return (
          <Box title={`Wall ${w.id}`} onClose={() => editor.select(null)}>
            <RectFields key={w.id} rect={w.rect} origin={origin} onChange={(r) => apply(setWall(plan, w.id, { rect: r }))} />
            <div className="mt-1.5">
              <Select
                label="Kind"
                value={w.kind}
                options={[
                  ["interior", "Interior (up to the ceiling)"],
                  ["eave", "Kneewall (eave)"],
                  ["gable", "Gable (up to the roof)"],
                ]}
                onChange={(v) => apply(setWall(plan, w.id, { kind: v as Wall["kind"] }))}
              />
            </div>
            {w.openings.length > 0 && (
              <>
                <p className="mt-2 text-xs text-[var(--muted)]">Doors and windows</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {w.openings.map((o) => (
                    <Btn key={o.id} className="max-w-full break-words" onClick={() => editor.select({ t: "opening", wallId: w.id, id: o.id })}>
                      {o.name ?? o.id}
                    </Btn>
                  ))}
                </div>
              </>
            )}
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Btn onClick={() => pick(addOpening(plan, roomKey, w.id, "door"))}>Add door</Btn>
              <Btn onClick={() => pick(addOpening(plan, roomKey, w.id, "window"))}>Add window</Btn>
              <ConfirmBtn confirmLabel="Tap again to delete" onConfirm={() => apply(deleteSelection(plan, roomKey, sel), null)}>
                Delete wall
              </ConfirmBtn>
            </div>
            {w.openings.length > 0 && <Note>Deleting a wall also deletes its doors and windows.</Note>}
          </Box>
        );
      })()}

      {sel?.t === "opening" && (() => {
        const w = plan.walls.find((x) => x.id === sel.wallId);
        const o = w?.openings.find((x) => x.id === sel.id);
        if (!w || !o) return null;
        return (
          <Box title={o.kind === "door" ? "Door" : "Window"} onClose={() => editor.select(null)}>
            <OpeningFields key={o.id} wall={w} o={o} origin={origin} onChange={(patch) => apply(setOpening(plan, w.id, o.id, patch))} />
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Btn onClick={() => editor.select({ t: "wall", id: w.id })}>Select its wall</Btn>
              <ConfirmBtn confirmLabel="Tap again to delete" onConfirm={() => apply(deleteSelection(plan, roomKey, sel), null)}>
                Delete {o.kind}
              </ConfirmBtn>
            </div>
          </Box>
        );
      })()}

      {sel?.t === "fixture" && (() => {
        const f = plan.fixtures.find((x) => x.id === sel.id);
        if (!f) return null;
        return (
          <Box title={f.name} onClose={() => editor.select(null)}>
            <FixtureFields key={f.id} f={f} origin={origin} onChange={(patch) => apply(setFixture(plan, f.id, patch))} />
            <div className="mt-2 flex flex-wrap gap-1.5">
              <ConfirmBtn confirmLabel="Tap again to delete" onConfirm={() => apply(deleteSelection(plan, roomKey, sel), null)}>
                Delete fixture
              </ConfirmBtn>
            </div>
          </Box>
        );
      })()}

      <div className="mt-3 border-t border-[var(--line)]">
        <Fold title="Rectangles" count={room.rects.length}>
          <div className="flex flex-wrap gap-1.5">
            {room.rects.map((r, i) => (
              <Pick key={i} on={sel?.t === "rect" && sel.i === i} onClick={() => editor.select({ t: "rect", i })}>
                {i + 1}: {c1(r[2] - r[0])} × {c1(r[3] - r[1])}
              </Pick>
            ))}
            <Btn onClick={() => pick(addRect(plan, roomKey))}>+ Niche / alcove</Btn>
          </div>
        </Fold>

        <Fold title="Walls, doors and windows" count={walls.length}>
          <div className="flex flex-wrap gap-1.5">
            {walls.map((w) => (
              <Pick key={w.id} on={sel?.t === "wall" && sel.id === w.id} onClick={() => editor.select({ t: "wall", id: w.id })}>
                {w.id}
                {w.openings.length ? ` (${w.openings.length})` : ""}
              </Pick>
            ))}
            <Btn onClick={() => pick(addWall(plan, roomKey))}>+ Wall</Btn>
          </div>
          <Note>In brackets: how many doors and windows a wall has. Pick a wall to see them or add one.</Note>
        </Fold>

        <Fold title="Fixtures" count={fixtures.length}>
          <div className="flex flex-wrap gap-1.5">
            {fixtures.map((f) => (
              <Pick key={f.id} on={sel?.t === "fixture" && sel.id === f.id} onClick={() => editor.select({ t: "fixture", id: f.id })}>
                {f.name}
              </Pick>
            ))}
          </div>
          <AddFixture onAdd={(k) => pick(addFixture(plan, roomKey, k))} />
        </Fold>

        <Fold title="Ceiling">
          <CeilingSection plan={plan} roomKey={roomKey} origin={origin} onChange={(p) => apply(p)} />
        </Fold>
      </div>
    </div>
  );
}

/** The nearest ancestor that scrolls (the side panel or the sheet). */
function scrollParent(el: HTMLElement | null): HTMLElement | null {
  for (let p = el?.parentElement ?? null; p; p = p.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  }
  return null;
}

/** A folded part of the panel; closed at first, so the sheet shows all of them at a glance. */
function Fold({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <details className="group border-b border-[var(--line)]">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-semibold [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">{title}</span>
        {count != null && <span className="font-normal tabular-nums text-[var(--muted)]">{count}</span>}
        <span aria-hidden="true" className="text-[var(--muted)] transition-transform group-open:rotate-90 motion-reduce:transition-none">›</span>
      </summary>
      <div className="pt-1 pb-3">{children}</div>
    </details>
  );
}

function Pick({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Btn variant={on ? "on" : "default"} aria-pressed={on} onClick={onClick} className="max-w-full break-words">
      {children}
    </Btn>
  );
}

function Box({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <section className="pt-1" aria-label={title}>
      <div className="flex items-center gap-2">
        <h3 className="min-w-0 flex-1 text-sm font-semibold break-words">
          {title} <span className="font-normal text-[var(--muted)]">in cm</span>
        </h3>
        <button type="button" onClick={onClose} className="-mr-2 min-h-11 min-w-11 cursor-pointer rounded-lg text-[var(--muted)] hover:bg-[var(--line)]/40" aria-label="Clear selection">
          ✕
        </button>
      </div>
      {children}
    </section>
  );
}

/** Fields side by side; two rows of three fit above the fold of a half-open sheet. */
function Row({ children, cols = 2 }: { children: ReactNode; cols?: 2 | 3 }) {
  return <div className={`mt-1.5 grid items-end gap-1.5 first:mt-0 ${cols === 3 ? "grid-cols-3" : "grid-cols-2"}`}>{children}</div>;
}

function Select({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <label htmlFor={id} className="flex min-w-0 flex-col gap-1 text-xs text-[var(--muted)]">
      {label}
      <select id={id} className={inputCls} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}

/** West / north / east / south edges and width / depth, cm from the room origin. */
function RectFields({ rect, origin, onChange }: { rect: Rect; origin: readonly [number, number]; onChange: (r: Rect) => void }) {
  const [x0, y0, x1, y1] = rect;
  const set = (i: 0 | 1 | 2 | 3, v: string) => {
    const n = num(v);
    if (n == null) return;
    const r: Rect = [...rect];
    r[i] = mm(origin[i % 2]! + n / 100);
    if (r[2] > r[0] && r[3] > r[1]) onChange(r);
  };
  const setSize = (axis: 0 | 1, v: string) => {
    const n = num(v);
    if (n == null || n <= 0) return;
    const r: Rect = [...rect];
    r[axis + 2] = mm(r[axis]! + n / 100);
    onChange(r);
  };
  return (
    <>
      <Row cols={3}>
        <Field label="West edge" value={c1(x0 - origin[0])} onCommit={(v) => set(0, v)} />
        <Field label="East edge" value={c1(x1 - origin[0])} onCommit={(v) => set(2, v)} />
        <Field label="Width" value={c1(x1 - x0)} onCommit={(v) => setSize(0, v)} />
      </Row>
      <Row cols={3}>
        <Field label="North edge" value={c1(y0 - origin[1])} onCommit={(v) => set(1, v)} />
        <Field label="South edge" value={c1(y1 - origin[1])} onCommit={(v) => set(3, v)} />
        <Field label="Depth" value={c1(y1 - y0)} onCommit={(v) => setSize(1, v)} />
      </Row>
    </>
  );
}

function OpeningFields({ wall, o, origin, onChange }: { wall: Wall; o: Opening; origin: readonly [number, number]; onChange: (p: Partial<Opening>) => void }) {
  const ax = alongX(wall.rect);
  const span = wallSpan(wall);
  const width = o.to - o.from;
  const [startName, endName] = ax ? ["west", "east"] : ["north", "south"];
  const [minusName, plusName] = ax ? ["north", "south"] : ["west", "east"];
  return (
    <>
      <Row cols={o.kind === "door" ? 3 : 2}>
        <Field
          label={`From ${ax ? "west" : "north"}`}
          value={openingStartRel(wall, o.from, origin)}
          onCommit={(v) => {
            const n = num(v);
            if (n != null) onChange(openingFromRel(wall, n, width, origin));
          }}
        />
        <Field
          label="Width"
          value={c1(width)}
          onCommit={(v) => {
            const n = num(v);
            if (n == null) return;
            const w = Math.max(MIN_OPENING, Math.min(span[1] - span[0], n / 100));
            onChange(openingFromRel(wall, openingStartRel(wall, o.from, origin), w, origin));
          }}
        />
        {o.kind === "door" ? (
          <Field label="Height" value={c1(o.height)} onCommit={(v) => { const n = num(v); if (n != null && n > 0) onChange({ height: mm(n / 100) }); }} />
        ) : (
          <>
            <Field label="Sill" value={c1(o.sill)} onCommit={(v) => { const n = num(v); if (n != null && n >= 0) onChange({ sill: mm(n / 100) }); }} />
            <Field label="Top" value={c1(o.top)} onCommit={(v) => { const n = num(v); if (n != null && n > 0) onChange({ top: mm(n / 100) }); }} />
          </>
        )}
      </Row>
      {o.kind === "door" && (
        <Row>
          <Select label="Hinge" value={o.hinge} options={[["start", `${cap(startName)} side`], ["end", `${cap(endName)} side`]]} onChange={(v) => onChange({ hinge: v as "start" | "end" })} />
          <Select label="Opens towards" value={String(o.swing)} options={[["-1", cap(minusName)], ["1", cap(plusName)]]} onChange={(v) => onChange({ swing: v === "1" ? 1 : -1 })} />
        </Row>
      )}
      <Field className="mt-1.5" label="Name" type="text" value={o.name ?? ""} maxLength={60} onCommit={(v) => onChange({ name: v.trim() || undefined })} />
    </>
  );
}

const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

function FixtureFields({ f, origin, onChange }: { f: Fixture; origin: readonly [number, number]; onChange: (p: Partial<Fixture>) => void }) {
  const z = (k: "z0" | "z1") => (v: string) => {
    const n = num(v);
    if (n != null && n >= 0) onChange({ [k]: mm(n / 100) });
  };
  const curtain = f.kind === "curtain";
  const state = (f.params.state as string | undefined) ?? "closed";
  const color = typeof f.params.color === "string" && /^#[0-9a-fA-F]{6}$/.test(f.params.color) ? f.params.color : "#cfc6b5";
  return (
    <>
      <RectFields rect={f.rect} origin={origin} onChange={(rect) => onChange({ rect })} />
      <Row>
        <Field label="Bottom, above the floor" value={c1(f.z0)} onCommit={z("z0")} />
        <Field label="Top, above the floor" value={c1(f.z1)} onCommit={z("z1")} />
      </Row>
      {f.z1 <= f.z0 && <p className="mt-1 text-xs text-[var(--danger)]">The top must be above the bottom.</p>}
      <Row>
        <Select label="Kind" value={f.kind} options={Object.entries(FIXTURE_LABEL) as [string, string][]} onChange={(v) => onChange({ kind: v as FixtureKind })} />
        <Field label="Name" type="text" value={f.name} maxLength={60} onCommit={(v) => v.trim() && onChange({ name: v.trim() })} />
      </Row>
      <Check label="Solid (furniture can't overlap it)" checked={f.solid} onChange={(v) => onChange({ solid: v })} />
      <Check label="Surface (things can stand on top)" checked={f.surface} onChange={(v) => onChange({ surface: v })} />
      {curtain && (
        <Row>
          <Select label="Curtain" value={state} options={[["closed", "Closed"], ["open", "Open"]]} onChange={(v) => onChange({ params: { ...f.params, state: v } })} />
          <label className="flex flex-col gap-1 text-xs text-[var(--muted)]">
            Colour
            <input type="color" className="h-11 w-16 cursor-pointer rounded-lg border border-[var(--field-border)] bg-transparent" value={color} onChange={(e) => onChange({ params: { ...f.params, color: e.target.value } })} />
          </label>
        </Row>
      )}
    </>
  );
}

function AddFixture({ onAdd }: { onAdd: (k: FixtureKind) => void }) {
  const [kind, setKind] = useState<FixtureKind>("post");
  const id = useId();
  return (
    <div className="mt-1.5 flex items-end gap-1.5">
      <label htmlFor={id} className="flex flex-1 flex-col gap-1 text-xs text-[var(--muted)]">
        Add a fixture
        <select id={id} className={inputCls} value={kind} onChange={(e) => setKind(e.target.value as FixtureKind)}>
          {ADDABLE_FIXTURES.map((k) => (
            <option key={k} value={k}>
              {FIXTURE_LABEL[k]}
            </option>
          ))}
        </select>
      </label>
      <Btn onClick={() => onAdd(kind)}>Add</Btn>
    </div>
  );
}

function CeilingSection({ plan, roomKey, origin, onChange }: { plan: FloorPlan; roomKey: string; origin: readonly [number, number]; onChange: (p: FloorPlan) => void }) {
  const { ceiling: c, own } = editedCeiling(plan, roomKey);
  const set = (next: Ceiling) => onChange(setCeiling(plan, roomKey, own, next));
  const h = (k: "northKneewallH" | "southKneewallH" | "flatH") => (v: string) => {
    const n = num(v);
    if (n != null && n >= 0 && c.type === "gable") set({ ...c, [k]: mm(n / 100) });
  };
  const y = (k: "northEaveY" | "southEaveY") => (v: string) => {
    const n = num(v);
    if (n != null && c.type === "gable") set({ ...c, [k]: mm(origin[1] + n / 100) });
  };
  return (
    <>
      <Check label="This room has its own ceiling" checked={own} onChange={(v) => onChange(setOwnCeiling(plan, roomKey, v))} />
      <Note>{own ? "Changes apply to this room only." : "Changes apply to every room without its own ceiling."}</Note>
      <Select label="Type" value={c.type} options={[["gable", "Pitched roof (gable)"], ["flat", "Flat"]]} onChange={(v) => set(switchCeilingType(c, v as Ceiling["type"], plan.ceiling))} />
      {c.type === "flat" ? (
        <Row>
          <Field label="Height (cm)" value={c1(c.h)} onCommit={(v) => { const n = num(v); if (n != null && n > 0) set({ ...c, h: mm(n / 100) }); }} />
        </Row>
      ) : (
        <>
          <Row>
            <Field label="Pitch (°)" value={c.pitchDeg} onCommit={(v) => { const n = num(v); if (n != null && n >= 5 && n <= 75) set({ ...c, pitchDeg: n }); }} />
            <Field label="Flat ceiling (cm)" value={c1(c.flatH)} onCommit={h("flatH")} />
          </Row>
          <Row>
            <Field label="North kneewall (cm)" value={c1(c.northKneewallH)} onCommit={h("northKneewallH")} />
            <Field label="South kneewall (cm)" value={c1(c.southKneewallH)} onCommit={h("southKneewallH")} />
          </Row>
          <Row>
            <Field label="North eave at (cm)" value={c1(c.northEaveY - origin[1])} onCommit={y("northEaveY")} />
            <Field label="South eave at (cm)" value={c1(c.southEaveY - origin[1])} onCommit={y("southEaveY")} />
          </Row>
          <Note>The dashed lines in the plan are where the ceiling is 1.50, 2.00 and 2.20 m high.</Note>
        </>
      )}
    </>
  );
}
