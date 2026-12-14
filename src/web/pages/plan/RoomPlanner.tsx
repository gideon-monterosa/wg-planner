/**
 * The room planner (/plan/room/:roomId): the room in plan view, 3D or walk mode with the Furnish, Layouts, Check and
 * Room tabs. Below 768 px the plan fills the page with the tabs in a bottom sheet over it; from 768 px they are a side
 * panel. A selected piece's bar replaces the tabs. Lazy-loaded by the Plan routes (it pulls in three.js).
 *
 * The page fills its parent: give the parent a height (e.g. the viewport minus the app bars).
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRooms } from "../../api.ts";
import type { Floor, FloorPlan, FurnitureModel, Placement } from "../../../shared/plan.ts";
import { useCreateFurniture, useFloors, useFurniture, useUpdateFurniture } from "../../planner/api.ts";
import type { CatalogItem } from "../../planner/catalog.ts";
import { buildRoomContext, carry, check, SURFACE_WALL_KINDS, TOP_HOST_KINDS, type CheckResult } from "../../planner/geometry.ts";
import { PlannerController, type PlannerMode, type ShowOptions } from "../../planner/scene/controller.ts";
import { BottomSheet } from "../../planner/ui/BottomSheet.tsx";
import { Btn, Empty, IconBtn, Note, Segmented } from "../../planner/ui/fields.tsx";
import { CatalogSection, FurnishTab, InRoomSection, LibrarySection } from "../../planner/ui/FurnishTab.tsx";
import { hintSeen, markHintSeen } from "../../planner/ui/hints.ts";
import { LayoutsSection } from "../../planner/ui/LayoutsSection.tsx";
import { PieceBar } from "../../planner/ui/PieceBar.tsx";
import { PieceEditor } from "../../planner/ui/PieceEditor.tsx";
import { autoPlace, duplicate, fromCatalog, fromModel, lookOf, newModelInput } from "../../planner/ui/pieces.ts";
import { RoomTab } from "../../planner/ui/RoomTab.tsx";
import { tapStop, type SheetHeights, type SheetStop } from "../../planner/ui/sheet.ts";
import { ShapeOverlay } from "../../planner/shape/ShapeOverlay.tsx";
import { ShapePanel } from "../../planner/shape/ShapePanel.tsx";
import { ShapeEditContext, useShapeEditor } from "../../planner/shape/useShapeEditor.ts";
import { turn90 } from "../../planner/ui/units.ts";
import { useLayoutEditor } from "../../planner/ui/useLayoutEditor.ts";
import { CheckTab, TabScore } from "../../planner/ui/CheckTab.tsx";
import { useDesignCheck } from "../../planner/ui/useDesignCheck.ts";
import { useMediaQuery } from "../../planner/ui/useMediaQuery.ts";

export interface RoomPlannerProps {
  /** The app room (`rooms.id`) to plan. */
  roomId: number;
  /** Task F's room settings panel (rename, owner, link to the app room), shown in the Room tab. */
  roomSettings?: ReactNode;
  /** Task G's "Edit shape" entry, shown in the Room tab. */
  editShape?: ReactNode;
  className?: string;
}

export default function RoomPlanner({ roomId, roomSettings, editShape, className = "" }: RoomPlannerProps) {
  const floors = useFloors();
  const rooms = useRooms();
  const floor = floors.data?.find((f) => f.plan.rooms.some((x) => x.roomId === roomId));
  const planRoom = floor?.plan.rooms.find((x) => x.roomId === roomId);
  const found = floor && planRoom ? { floor, planRoom } : null;
  const room = rooms.data?.find((r) => r.id === roomId);
  const name = room?.name ?? found?.planRoom.label ?? found?.planRoom.key ?? "Room";

  if (floors.isPending) return <Centered className={className}>Loading the floor plan…</Centered>;
  if (floors.error) return <Centered className={className}>The floor plan couldn't be loaded. Check your connection and reload.</Centered>;
  if (!found) {
    return (
      <Centered className={className}>
        <p className="text-base font-semibold text-[var(--fg)]">{room ? `${room.name} isn't on a floor plan yet` : "This room isn't on a floor plan"}</p>
        <p className="max-w-sm">
          Only rooms drawn on a floor plan can be furnished here. Ask in Claude Code to add it with the edit-floorplan skill, then come back.
        </p>
      </Centered>
    );
  }
  return <Planner key={`${found.floor.id}:${found.planRoom.key}`} roomId={roomId} name={name} floor={found.floor} plan={found.floor.plan} roomKey={found.planRoom.key} roomSettings={roomSettings} editShape={editShape} className={className} />;
}

function Centered({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`flex h-full min-h-[50dvh] flex-col items-center justify-center gap-2 p-6 text-center text-sm text-[var(--muted)] ${className}`}>{children}</div>;
}

const SHOW_KEY = "planner.show";
function loadShow(): ShowOptions {
  const def: ShowOptions = { dims: true, names: true, ceiling: false };
  try {
    return { ...def, ...(JSON.parse(localStorage.getItem(SHOW_KEY) ?? "{}") as Partial<ShowOptions>) };
  } catch {
    return def;
  }
}

/** One line each (they must fit 360 px). The modes' hints show once per browser, the other two every time. */
const coarse = typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches;
const HINTS: Record<PlannerMode, string> = {
  plan: "Tap a piece to select it, then drag it",
  orbit: "Drag to look around, tap a piece to select it",
  walk: coarse ? "Use the stick to walk, drag to look around" : "WASD or the stick to walk, drag to look around",
};
const MEASURE_HINT = "Tap two points on the floor to measure";
const MODES: readonly (readonly [PlannerMode, string])[] = [
  ["plan", "Plan"],
  ["orbit", "3D"],
  ["walk", "Walk"],
];

type Tab = "furnish" | "layouts" | "check" | "room";
const TABS: readonly (readonly [Tab, string])[] = [
  ["furnish", "Furnish"],
  ["layouts", "Layouts"],
  ["check", "Check"],
  ["room", "Room"],
];

interface PlannerProps {
  roomId: number;
  name: string;
  floor: Floor;
  plan: FloorPlan;
  roomKey: string;
  roomSettings?: ReactNode;
  editShape?: ReactNode;
  className: string;
}

function Planner({ roomId, name, floor, plan: savedPlan, roomKey, roomSettings, editShape, className }: PlannerProps) {
  // Task G: while the shape editor is open the planner shows its draft, so furniture warnings follow it live.
  const shape = useShapeEditor(floor, roomKey);
  const plan = shape.session?.draft ?? savedPlan;
  const ed = useLayoutEditor(roomId);
  const { doc, commit } = ed;
  const furniture = useFurniture();
  const createModel = useCreateFurniture();
  const updateModel = useUpdateFurniture();

  const [selected, setSelected] = useState<string | null>(null);
  const [mode, setMode] = useState<PlannerMode>("plan");
  const [show, setShowState] = useState<ShowOptions>(loadShow);
  const [measuring, setMeasuring] = useState(false);
  const [tab, setTab] = useState<Tab>("furnish");
  const wide = useMediaQuery("(min-width: 768px)");
  const [stop, setStop] = useState<SheetStop>("peek");
  const [sheet, setSheet] = useState<SheetHeights | null>(null);
  /** The sheet's height at peek with the tabs in it. */
  const [tabsPeek, setTabsPeek] = useState<number | null>(null);
  const [hint, setHint] = useState<string | null>(() => (hintSeen("plan") ? null : HINTS.plan));
  const [noWebGl, setNoWebGl] = useState(false);
  const [libError, setLibError] = useState<string | null>(null);

  const ctx = useMemo(() => buildRoomContext(plan, roomKey, doc.closedDoors), [plan, roomKey, doc.closedDoors]);
  const checks = useMemo(() => {
    const m = new Map<string, CheckResult>();
    for (const p of doc.placements) m.set(p.id, check(ctx, doc.placements, p));
    return m;
  }, [ctx, doc.placements]);
  const sel = selected ? doc.placements.find((p) => p.id === selected) : undefined;
  // Design check: quick while its tab is open, lazier otherwise (it only feeds the tab's score then).
  const design = useDesignCheck(ctx, doc.placements, tab === "check" ? 250 : 1200);

  // Latest values for event handlers that outlive a render.
  const latest = useRef({ doc, ctx, sel, commit, undo: ed.undo, mode, shapeEditing: shape.editing });
  useLayoutEffect(() => {
    latest.current = { doc, ctx, sel, commit, undo: ed.undo, mode, shapeEditing: shape.editing };
  });

  // The piece selected last: lamps and the like land on it, though its bar hides the Furnish tab while it is selected.
  const lastSelected = useRef<string | null>(null);
  useEffect(() => {
    if (selected) lastSelected.current = selected;
  }, [selected]);

  /* ---- scene ---- */
  const stageRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const ctrl = useRef<PlannerController | null>(null);
  const [ctrlReady, setCtrlReady] = useState<PlannerController | null>(null);
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    let c: PlannerController;
    try {
      c = new PlannerController(el, { plan, roomKey, placements: latest.current.doc.placements, closedDoors: latest.current.doc.closedDoors, show: loadShow() });
    } catch {
      setNoWebGl(true);
      return;
    }
    ctrl.current = c;
    setCtrlReady(c);
    const offs = [
      c.on("select", setSelected),
      c.on("change", (placements) => {
        const L = latest.current;
        L.commit({ ...L.doc, placements });
      }),
      c.on("drag", (active) => ed.hold(active)),
      c.on("measure", setMeasuring),
    ];
    return () => {
      for (const off of offs) off();
      c.dispose();
      ctrl.current = null;
      setCtrlReady(null);
    };
    // The controller lives as long as the page; plan/room changes go through setPlan below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const onHeights = useCallback((h: SheetHeights) => {
    setSheet(h);
    if (!latest.current.sel && !latest.current.shapeEditing) setTabsPeek(h.peek);
  }, []);
  // Walking has no insets: there the canvas itself ends above the sheet, which keeps the joystick reachable.
  const walkBottom = !wide && mode === "walk" ? (sheet?.peek ?? 0) : 0;
  // Fit the room between the toolbar and the sheet. Full keeps half's inset, and the selected piece's taller bar keeps
  // the tabs' inset: the room must not jump between tapping a piece and dragging it (the plan's margin absorbs it).
  const insetBottom = wide || !sheet || mode === "walk" ? 0 : stop === "peek" ? (tabsPeek ?? sheet.peek) : sheet.half;
  useEffect(() => {
    const bar = barRef.current;
    if (!bar || !ctrlReady) return;
    const update = () => {
      // Beside the side panel nothing covers the bottom but the home indicator.
      const safe = wide ? parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--safe-bottom")) || 0 : 0;
      ctrlReady.setInsets({ top: bar.offsetTop + bar.offsetHeight, bottom: insetBottom + safe });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(bar);
    return () => ro.disconnect();
  }, [ctrlReady, insetBottom, wide]);
  useEffect(() => ctrl.current?.setPlan(plan, roomKey), [plan, roomKey]);
  useEffect(() => ctrl.current?.setPlacements(doc.placements), [doc.placements]);
  useEffect(() => ctrl.current?.setClosedDoors(doc.closedDoors), [doc.closedDoors]);
  useEffect(() => ctrl.current?.setSelected(selected), [selected]);
  useEffect(() => ctrl.current?.setMode(mode), [mode]);
  useEffect(() => {
    ctrl.current?.setShow(show);
    try {
      localStorage.setItem(SHOW_KEY, JSON.stringify(show));
    } catch {
      /* ignore */
    }
  }, [show]);
  // Shape editing: plan view, furniture dimmed and not selectable, the panel shows the editor.
  useEffect(() => {
    ctrl.current?.setShapeEditing(shape.editing);
    panelRef.current?.scrollTo?.({ top: 0 });
    if (!shape.editing) return;
    setMode("plan");
    setMeasuring(false);
    setSelected(null);
    setStop("half");
    setHint(null);
    return () => setStop("peek");
  }, [shape.editing]);
  // Drop a selection whose piece is gone (undo, reload).
  useEffect(() => {
    if (selected && !doc.placements.some((p) => p.id === selected)) setSelected(null);
  }, [doc.placements, selected]);

  // The panel shows something else: start at its top.
  useEffect(() => panelRef.current?.scrollTo?.({ top: 0 }), [selected, tab]);

  /* ---- hint ---- */
  useEffect(() => markHintSeen("plan"), []);
  useEffect(() => {
    if (!hint) return;
    const t = setTimeout(() => setHint(null), 5000);
    return () => clearTimeout(t);
  }, [hint]);

  /* ---- edits ---- */
  const setPlacements = useCallback((placements: Placement[]) => {
    const L = latest.current;
    L.commit({ ...L.doc, placements });
  }, []);

  const apply = useCallback(
    (next: Placement, moves = false) => {
      const { doc: d, ctx: c } = latest.current;
      const old = d.placements.find((p) => p.id === next.id);
      if (!old) return;
      setPlacements(moves ? carry(c, d.placements, old)(next) : d.placements.map((p) => (p.id === next.id ? next : p)));
    },
    [setPlacements],
  );

  const add = useCallback(
    (p: Placement, auto = true) => {
      const { doc: d, ctx: c, sel: s } = latest.current;
      const last = d.placements.find((q) => q.id === lastSelected.current && (TOP_HOST_KINDS.includes(q.kind) || SURFACE_WALL_KINDS.includes(q.kind)));
      const placed = auto ? autoPlace(c, d.placements, p, s ?? last) : p;
      setPlacements([...d.placements, placed]);
      setSelected(placed.id);
      setStop("peek"); // show where it landed
    },
    [setPlacements],
  );

  const remove = useCallback(() => {
    const { doc: d, sel: s } = latest.current;
    if (!s) return;
    setPlacements(d.placements.filter((p) => p.id !== s.id));
    setSelected(null);
    setStop("peek");
  }, [setPlacements]);

  const turn = useCallback(() => {
    const s = latest.current.sel;
    if (s) apply({ ...s, rot: turn90(s.rot) }, true);
  }, [apply]);

  const toggleDoor = (id: string) => {
    const has = doc.closedDoors.includes(id);
    commit({ ...doc, closedDoors: has ? doc.closedDoors.filter((d) => d !== id) : [...doc.closedDoors, id] });
  };

  const saveToLibrary = async () => {
    if (!sel) return;
    setLibError(null);
    try {
      const existing = sel.modelId != null ? furniture.data?.find((m) => m.id === sel.modelId) : undefined;
      if (existing) await updateModel.mutateAsync({ id: existing.id, ...lookOf(sel) });
      else {
        const m = await createModel.mutateAsync(newModelInput(sel));
        apply({ ...sel, modelId: m.id });
      }
    } catch {
      setLibError("Couldn't save to My furniture. Try again.");
    }
  };

  /* ---- keyboard ---- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      const L = latest.current;
      if (L.shapeEditing) return; // the shape panel has its own keys
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        L.undo();
        return;
      }
      if (!L.sel || L.mode === "walk" || e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === "r") {
        turn();
        return;
      }
      if (key === "delete" || key === "backspace") {
        e.preventDefault();
        remove();
        return;
      }
      const st = e.shiftKey ? 0.1 : 0.01;
      const mv = ({ arrowleft: [-st, 0], arrowright: [st, 0], arrowup: [0, -st], arrowdown: [0, st] } as Record<string, [number, number]>)[key];
      if (mv) {
        e.preventDefault();
        apply({ ...L.sel, x: +(L.sel.x + mv[0]).toFixed(3), y: +(L.sel.y + mv[1]).toFixed(3) }, true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [apply, remove, turn]);

  /* ---- UI ---- */
  const chooseMode = (m: PlannerMode) => {
    setMode(m);
    if (m === "walk") {
      setMeasuring(false);
      setSelected(null);
      setStop("peek");
    }
    setHint(hintSeen(m) ? null : HINTS[m]);
    markHintSeen(m);
  };
  const toggleMeasure = () => {
    const on = ctrl.current?.toggleMeasure() ?? false;
    setHint(on ? MEASURE_HINT : null);
    if (on) setStop("peek");
  };
  const openTab = (t: Tab) => {
    setTab(t);
    setStop((s) => (s === "peek" ? "half" : s));
  };
  const done = () => {
    setSelected(null);
    setStop("peek");
  };
  const result = sel && (checks.get(sel.id) ?? check(ctx, doc.placements, sel));

  const header = shape.editing ? (
    null
  ) : sel && result ? (
    <PieceBar
      piece={sel}
      result={result}
      onTurn={turn}
      onDuplicate={() => add(duplicate(sel), false)}
      onDelete={remove}
      onDone={done}
      onEdit={wide ? undefined : () => setStop(tapStop)}
      editing={stop !== "peek"}
    />
  ) : (
    <div role="tablist" aria-label="Panel" className="flex border-b border-[var(--line)] px-1">
      {TABS.map(([t, label]) => (
        <button
          key={t}
          type="button"
          role="tab"
          aria-selected={tab === t}
          onClick={() => openTab(t)}
          className={`flex min-h-11 flex-auto cursor-pointer items-center justify-center border-b-2 px-2 text-sm whitespace-nowrap hover:bg-[var(--line)]/40 focus-visible:-outline-offset-2 ${
            tab === t ? "border-[var(--accent)] font-semibold text-[var(--accent)]" : "border-transparent text-[var(--muted)]"
          }`}
        >
          {label}
          {t === "check" && design && <TabScore items={design} />}
        </button>
      ))}
    </div>
  );

  const body = shape.editing ? (
    <div aria-label="Shape editor" role="group">
      <ShapePanel editor={shape} roomKey={roomKey} />
    </div>
  ) : sel && result ? (
    <div className="pt-3">
      {libError && (
        <p role="alert" className="mb-2 text-sm text-[var(--danger)]">
          {libError}
        </p>
      )}
      <PieceEditor
        key={sel.id}
        ctx={ctx}
        placements={doc.placements}
        piece={sel}
        result={result}
        models={furniture.data ?? []}
        onApply={apply}
        onSaveToLibrary={saveToLibrary}
        savingToLibrary={createModel.isPending || updateModel.isPending}
      />
    </div>
  ) : (
    <div role="tabpanel" aria-label={TABS.find(([t]) => t === tab)![1]} className="pt-3">
      {tab === "furnish" ? (
        <FurnishTab>
          {ed.loading ? (
            <Note>Loading the layout…</Note>
          ) : doc.placements.length === 0 ? (
            <Empty>The room is empty. Place a piece: it lands on a free spot and you can drag it.</Empty>
          ) : null}
          <LibrarySection models={furniture.data} onPlace={(m: FurnitureModel) => add(fromModel(m))} />
          <CatalogSection onAdd={(it: CatalogItem) => add(fromCatalog(it))} />
          <InRoomSection
            placements={doc.placements}
            checks={checks}
            onSelect={(id) => {
              setSelected(id);
              setStop("peek");
            }}
          />
        </FurnishTab>
      ) : tab === "layouts" ? (
        <div className="pb-7">
          {ed.layouts ? (
            <LayoutsSection
              roomId={roomId}
              plan={plan}
              roomKey={roomKey}
              layouts={ed.layouts}
              activeId={ed.active?.id}
              placements={doc.placements}
              closedDoors={doc.closedDoors}
              flush={ed.flush}
            />
          ) : (
            <Note>{ed.loading ? "Loading the layouts…" : "The layouts couldn't be loaded. Check your connection and reload."}</Note>
          )}
        </div>
      ) : tab === "check" ? (
        <CheckTab items={design} />
      ) : (
        <ShapeEditContext.Provider value={{ start: shape.start, editing: shape.editing }}>
          <RoomTab
            plan={plan}
            roomKey={roomKey}
            ctx={ctx}
            closedDoors={doc.closedDoors}
            onToggleDoor={toggleDoor}
            show={show}
            onShow={(s) => setShowState((o) => ({ ...o, ...s }))}
            onClearMeasure={() => ctrl.current?.clearMeasure()}
            editShape={editShape}
            roomSettings={roomSettings}
          />
        </ShapeEditContext.Provider>
      )}
    </div>
  );

  return (
    <div className={`h-full min-h-0 overflow-hidden bg-[var(--bg)] md:grid md:grid-rows-[minmax(0,1fr)] md:grid-cols-[minmax(0,1fr)_320px] min-[1100px]:grid-cols-[minmax(0,1fr)_360px] ${className}`}>
      <div className="relative h-full min-h-0 overflow-hidden">
        <h1 className="sr-only">{name}</h1>
        <div ref={stageRef} className="absolute inset-x-0 top-0 isolate" style={{ bottom: walkBottom }} />
        {noWebGl && <p role="alert" className="absolute inset-x-4 top-20 text-center text-sm text-[var(--muted)]">3D isn't available in this browser (WebGL is off).</p>}
        {shape.session && mode === "plan" && ctrlReady && (
          <ShapeOverlay
            ctrl={ctrlReady}
            plan={shape.session.draft}
            roomKey={roomKey}
            sel={shape.session.sel}
            onSelect={shape.select}
            onDragStart={shape.checkpoint}
            onDrag={(p) => shape.change(p, false)}
          />
        )}
        <div ref={barRef} className="pointer-events-none absolute inset-x-2.5 top-2.5 flex h-11 items-center gap-1.5 *:pointer-events-auto">
          {!shape.editing && <Segmented label="View" options={MODES} value={mode} onChange={chooseMode} className="shrink-0" />}
          {mode !== "walk" && !shape.editing && (
            <ToolButton>
              <IconBtn label="Measure" aria-pressed={measuring} variant={measuring ? "on" : "default"} onClick={toggleMeasure}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 16.5 16.5 3 21 7.5 7.5 21z" />
                  <path d="m7 12.5 2 2M10 9.5l3 3M13 6.5l2 2" />
                </svg>
              </IconBtn>
            </ToolButton>
          )}
          {mode !== "walk" && (
            <ToolButton>
              <IconBtn label="Show whole room" onClick={() => ctrl.current?.fit()}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4" />
                </svg>
              </IconBtn>
            </ToolButton>
          )}
          {!shape.editing && (
            <ToolButton>
              <IconBtn label="Undo" title="Undo (Ctrl+Z)" onClick={ed.undo} disabled={!ed.canUndo}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M9 14 4 9l5-5" />
                  <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
                </svg>
              </IconBtn>
            </ToolButton>
          )}
          <SaveStatus status={ed.status} />
        </div>

        {ed.conflict ? (
          // Above the sheet, so it can be answered at every stop.
          <div role="alert" className="absolute inset-x-2.5 top-[62px] z-30 flex flex-wrap items-center gap-2 rounded-lg border border-[var(--field-border)] bg-[var(--surface)] p-3 text-sm">
            <span className="flex-1 basis-60">Someone else changed this layout while you were editing.</span>
            <Btn onClick={ed.reloadTheirs}>Reload theirs</Btn>
            <Btn variant="primary" onClick={ed.keepMine}>
              Keep mine (overwrite)
            </Btn>
          </div>
        ) : (
          <div aria-live="polite" className="pointer-events-none absolute inset-x-2.5 top-[62px] flex">
            {hint && <p className="truncate rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1 text-xs text-[var(--muted)]">{hint}</p>}
          </div>
        )}

        {!wide && (
          <BottomSheet label="Planner panel" stop={stop} onStop={setStop} onHeights={onHeights} header={header} bodyRef={panelRef}>
            {body}
          </BottomSheet>
        )}
      </div>

      {wide && (
        <aside aria-label="Planner panel" className="flex min-h-0 flex-col border-l border-[var(--line)] bg-[var(--surface)]">
          {header}
          <div ref={panelRef} className="min-h-0 flex-1 overflow-y-auto px-4 pb-[env(safe-area-inset-bottom)]">
            {body}
          </div>
        </aside>
      )}
    </div>
  );
}

/** A solid backing, so a disabled (see-through) button stays readable over the plan. */
function ToolButton({ children }: { children: ReactNode }) {
  return <span className="inline-flex shrink-0 rounded-lg bg-[var(--surface)]">{children}</span>;
}

const STATUS_TEXT: Partial<Record<ReturnType<typeof useLayoutEditor>["status"], string>> = {
  saving: "Saving…",
  pending: "Unsaved",
  saved: "Saved",
  conflict: "Conflict",
  error: "Not saved",
};

function SaveStatus({ status }: { status: ReturnType<typeof useLayoutEditor>["status"] }) {
  const text = STATUS_TEXT[status];
  if (!text) return null;
  const color = status === "conflict" || status === "error" ? "text-[var(--danger)]" : "text-[var(--muted)]";
  return (
    <span role="status" className={`ml-auto min-w-0 truncate rounded bg-[var(--bg)]/80 px-1 text-xs ${color}`}>
      {text}
    </span>
  );
}
