/**
 * The shape editor's panel (desktop side panel, phone bottom sheet): save / cancel / undo, the selection's numbers,
 * lists to pick rectangles, walls, openings and fixtures, "add" buttons and the ceiling.
 * Numbers are centimetres; positions are relative to the room's north-west corner (x east, y south).
 */
import { useEffect, useId, useState, type ReactNode } from "react";
import type { Ceiling, Fixture, FloorPlan, Opening, Rect, Wall } from "../../../shared/plan.ts";
import { Btn, Check, ConfirmBtn, Field, H2, Note, inputCls } from "../ui/fields.tsx";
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
    <div className="pb-7">
      <div className="sticky top-0 z-10 -mx-4 flex flex-wrap items-center gap-1.5 border-b border-[var(--line)] bg-[var(--surface)] px-4 py-2">
        <h2 className="mr-auto text-base font-semibold">Edit shape</h2>
        {/* One group, so a narrow panel wraps the buttons together under the heading instead of breaking "Save shape". */}
        <div className="ml-auto flex gap-1.5 whitespace-nowrap">
          <Btn onClick={editor.undo} disabled={!s.undo.length}>Undo</Btn>
          <Btn onClick={() => (!editor.dirty || window.confirm("Discard your changes to the shape?")) && editor.cancel()}>Cancel</Btn>
          <Btn variant="primary" onClick={() => void editor.submit()} disabled={s.saving || !editor.dirty}>
            {s.saving ? "Saving…" : "Save shape"}
          </Btn>
        </div>
      </div>

      {s.conflict && (
        <div role="alert" className="mt-3 rounded-lg border border-[var(--danger)] p-3 text-sm">
          <p className="mb-2 font-medium">Someone else saved the floor meanwhile.</p>
          <div className="flex flex-wrap gap-1.5">
            <Btn onClick={editor.reload}>Reload (discard my changes)</Btn>
            <Btn variant="primary" onClick={editor.reapply}>Re-apply my room's changes on top</Btn>
          </div>
        </div>
      )}
      {s.errors.length > 0 && (
        <div role="alert" className="mt-3 rounded-lg border border-[var(--danger)] p-3 text-sm text-[var(--danger)]">
          <p className="mb-1 font-medium">Can't save yet:</p>
          <ul className="list-disc pl-5">
            {s.errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}
      {s.notice && <p role="status" className="mt-3 rounded-lg bg-[var(--line)]/60 p-3 text-sm">{s.notice}</p>}
      {warn && <p role="alert" className="mt-3 text-sm text-[var(--danger)]">{warn}</p>}

      {!sel && (
        <Note>
          Tap a rectangle, wall, door, window or fixture in the plan, or pick it below. Drag the round handles; numbers are cm from the room's
          north-west corner (x east, y south). Snaps to 1 cm and to walls within 5 cm.
        </Note>
      )}

      {sel?.t === "rect" && room.rects[sel.i] && (
        <Box title={`Rectangle ${sel.i + 1}`} onClose={() => editor.select(null)}>
          <RectFields rect={room.rects[sel.i]!} origin={origin} onChange={(r) => apply(setRect(plan, roomKey, sel.i, r))} />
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
            <RectFields rect={w.rect} origin={origin} onChange={(r) => apply(setWall(plan, w.id, { rect: r }))} />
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
            {w.openings.length > 0 && (
              <>
                <p className="mt-2 text-xs text-[var(--muted)]">Openings</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {w.openings.map((o) => (
                    <Btn key={o.id} onClick={() => editor.select({ t: "opening", wallId: w.id, id: o.id })}>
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
            {w.openings.some((o) => o.kind === "door") && <Note>Deleting a wall removes its doors; layouts that marked them closed lose that mark.</Note>}
          </Box>
        );
      })()}

      {sel?.t === "opening" && (() => {
        const w = plan.walls.find((x) => x.id === sel.wallId);
        const o = w?.openings.find((x) => x.id === sel.id);
        if (!w || !o) return null;
        return (
          <Box title={o.kind === "door" ? "Door" : "Window"} onClose={() => editor.select(null)}>
            <OpeningFields wall={w} o={o} origin={origin} onChange={(patch) => apply(setOpening(plan, w.id, o.id, patch))} />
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
            <FixtureFields f={f} origin={origin} onChange={(patch) => apply(setFixture(plan, f.id, patch))} />
            <div className="mt-2 flex flex-wrap gap-1.5">
              <ConfirmBtn confirmLabel="Tap again to delete" onConfirm={() => apply(deleteSelection(plan, roomKey, sel), null)}>
                Delete fixture
              </ConfirmBtn>
            </div>
          </Box>
        );
      })()}

      <H2>Rectangles</H2>
      <div className="flex flex-wrap gap-1.5">
        {room.rects.map((r, i) => (
          <Btn key={i} variant={sel?.t === "rect" && sel.i === i ? "on" : "default"} onClick={() => editor.select({ t: "rect", i })}>
            {i + 1}: {c1(r[2] - r[0])} × {c1(r[3] - r[1])}
          </Btn>
        ))}
        <Btn onClick={() => pick(addRect(plan, roomKey))}>+ Niche / alcove</Btn>
      </div>

      <H2>Walls</H2>
      <div className="flex flex-wrap gap-1.5">
        {walls.map((w) => (
          <Btn key={w.id} variant={sel?.t === "wall" && sel.id === w.id ? "on" : "default"} onClick={() => editor.select({ t: "wall", id: w.id })}>
            {w.id}
            {w.openings.length ? ` (${w.openings.length})` : ""}
          </Btn>
        ))}
        <Btn onClick={() => pick(addWall(plan, roomKey))}>+ Wall</Btn>
      </div>

      <H2>Fixtures</H2>
      <div className="flex flex-wrap gap-1.5">
        {fixtures.map((f) => (
          <Btn key={f.id} variant={sel?.t === "fixture" && sel.id === f.id ? "on" : "default"} onClick={() => editor.select({ t: "fixture", id: f.id })}>
            {f.name}
          </Btn>
        ))}
      </div>
      <AddFixture onAdd={(k) => pick(addFixture(plan, roomKey, k))} />

      <CeilingSection plan={plan} roomKey={roomKey} origin={origin} onChange={(p) => apply(p)} />
    </div>
  );
}

function Box({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <section className="mt-3 rounded-lg border border-[var(--field-border)] p-3" aria-label={title}>
      <div className="mb-1 flex items-center gap-2">
        <h3 className="mr-auto font-semibold">{title}</h3>
        <button type="button" onClick={onClose} className="min-h-11 min-w-11 cursor-pointer text-[var(--muted)]" aria-label="Clear selection">
          ✕
        </button>
      </div>
      {children}
    </section>
  );
}

function Row({ children }: { children: ReactNode }) {
  return <div className="mt-1.5 flex gap-1.5">{children}</div>;
}

function Select({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <label htmlFor={id} className="mt-1.5 flex min-w-0 flex-1 flex-col gap-1 text-xs text-[var(--muted)]">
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
      <Row>
        <Field label="West edge (x0, cm)" value={c1(x0 - origin[0])} onCommit={(v) => set(0, v)} />
        <Field label="East edge (x1, cm)" value={c1(x1 - origin[0])} onCommit={(v) => set(2, v)} />
      </Row>
      <Row>
        <Field label="North edge (y0, cm)" value={c1(y0 - origin[1])} onCommit={(v) => set(1, v)} />
        <Field label="South edge (y1, cm)" value={c1(y1 - origin[1])} onCommit={(v) => set(3, v)} />
      </Row>
      <Row>
        <Field label="Width (cm)" value={c1(x1 - x0)} onCommit={(v) => setSize(0, v)} />
        <Field label="Depth (cm)" value={c1(y1 - y0)} onCommit={(v) => setSize(1, v)} />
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
      <Field label="Name" type="text" value={o.name ?? ""} maxLength={60} onCommit={(v) => onChange({ name: v.trim() || undefined })} />
      <Row>
        <Field
          label={`Start (${ax ? "x" : "y"}, cm)`}
          value={openingStartRel(wall, o.from, origin)}
          onCommit={(v) => {
            const n = num(v);
            if (n != null) onChange(openingFromRel(wall, n, width, origin));
          }}
        />
        <Field
          label="Width (cm)"
          value={c1(width)}
          onCommit={(v) => {
            const n = num(v);
            if (n == null) return;
            const w = Math.max(MIN_OPENING, Math.min(span[1] - span[0], n / 100));
            onChange(openingFromRel(wall, openingStartRel(wall, o.from, origin), w, origin));
          }}
        />
      </Row>
      {o.kind === "door" ? (
        <>
          <Row>
            <Field label="Height (cm)" value={c1(o.height)} onCommit={(v) => { const n = num(v); if (n != null && n > 0) onChange({ height: mm(n / 100) }); }} />
          </Row>
          <Select label="Hinge" value={o.hinge} options={[["start", `${cap(startName)} side`], ["end", `${cap(endName)} side`]]} onChange={(v) => onChange({ hinge: v as "start" | "end" })} />
          <Select label="Opens towards" value={String(o.swing)} options={[["-1", cap(minusName)], ["1", cap(plusName)]]} onChange={(v) => onChange({ swing: v === "1" ? 1 : -1 })} />
          <Note>The swing arc shows in the plan.</Note>
        </>
      ) : (
        <Row>
          <Field label="Sill (cm)" value={c1(o.sill)} onCommit={(v) => { const n = num(v); if (n != null && n >= 0) onChange({ sill: mm(n / 100) }); }} />
          <Field label="Top (cm)" value={c1(o.top)} onCommit={(v) => { const n = num(v); if (n != null && n > 0) onChange({ top: mm(n / 100) }); }} />
        </Row>
      )}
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
      <Row>
        <Select label="Kind" value={f.kind} options={Object.entries(FIXTURE_LABEL) as [string, string][]} onChange={(v) => onChange({ kind: v as FixtureKind })} />
        <Field label="Name" type="text" value={f.name} maxLength={60} onCommit={(v) => v.trim() && onChange({ name: v.trim() })} />
      </Row>
      <RectFields rect={f.rect} origin={origin} onChange={(rect) => onChange({ rect })} />
      <Row>
        <Field label="From height (z0, cm)" value={c1(f.z0)} onCommit={z("z0")} />
        <Field label="To height (z1, cm)" value={c1(f.z1)} onCommit={z("z1")} />
      </Row>
      {f.z1 <= f.z0 && <p className="mt-1 text-xs text-[var(--danger)]">z1 must be above z0.</p>}
      <Check label="Solid (furniture can't overlap it)" checked={f.solid} onChange={(v) => onChange({ solid: v })} />
      <Check label="Surface (things can stand on top)" checked={f.surface} onChange={(v) => onChange({ surface: v })} />
      {curtain && (
        <Row>
          <Select label="Curtain" value={state} options={[["closed", "Closed"], ["open", "Open"]]} onChange={(v) => onChange({ params: { ...f.params, state: v } })} />
          <label className="mt-1.5 flex flex-col gap-1 text-xs text-[var(--muted)]">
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
      <H2>Ceiling</H2>
      <Check label="This room has its own ceiling" checked={own} onChange={(v) => onChange(setOwnCeiling(plan, roomKey, v))} />
      <Note>{own ? "Changes apply to this room only." : "This is the floor's ceiling: changes apply to every room that has no own ceiling."}</Note>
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
            <Field label="North eave (y, cm)" value={c1(c.northEaveY - origin[1])} onCommit={y("northEaveY")} />
            <Field label="South eave (y, cm)" value={c1(c.southEaveY - origin[1])} onCommit={y("southEaveY")} />
          </Row>
          <Note>Dashed lines in the plan show where the ceiling is 1.50, 2.00 and 2.20 m high.</Note>
        </>
      )}
    </>
  );
}
