/**
 * The room planner (/plan/:roomId): the room in plan view, 3D or walk mode with a Furnish and a Room panel, ported
 * from the "Zimmer 1 planner" artifact. Lazy-loaded by the Plan routes (it pulls in three.js).
 *
 * The page fills its parent: give the parent a height (e.g. the viewport minus the app bars).
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRooms } from "../../api.ts";
import type { Floor, FloorPlan, FurnitureModel, Placement } from "../../../shared/plan.ts";
import { useCreateFurniture, useFloors, useFurniture, useUpdateFurniture } from "../../planner/api.ts";
import type { CatalogItem } from "../../planner/catalog.ts";
import { buildRoomContext, carry, check, netFloorArea, type CheckResult } from "../../planner/geometry.ts";
import { PlannerController, type PlannerMode, type ShowOptions } from "../../planner/scene/controller.ts";
import { Btn } from "../../planner/ui/fields.tsx";
import { CatalogSection, DoorsSection, FurnishTab, InRoomSection, LibrarySection } from "../../planner/ui/FurnishTab.tsx";
import { LayoutsSection } from "../../planner/ui/LayoutsSection.tsx";
import { PieceEditor } from "../../planner/ui/PieceEditor.tsx";
import { autoPlace, duplicate, fromCatalog, fromModel, lookOf, newModelInput } from "../../planner/ui/pieces.ts";
import { RoomTab } from "../../planner/ui/RoomTab.tsx";
import { ShapeOverlay } from "../../planner/shape/ShapeOverlay.tsx";
import { ShapePanel } from "../../planner/shape/ShapePanel.tsx";
import { ShapeEditContext, useShapeEditor } from "../../planner/shape/useShapeEditor.ts";
import { turn90 } from "../../planner/ui/units.ts";
import { useLayoutEditor } from "../../planner/ui/useLayoutEditor.ts";
import { CheckTab, ScoreChip, TabScore } from "../../planner/ui/CheckTab.tsx";
import { useDesignCheck } from "../../planner/ui/useDesignCheck.ts";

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

const HINTS: Record<PlannerMode, string> = {
  plan: "Tap a piece to select it, then drag it · dragging anywhere else pans the view",
  orbit: "Drag to look around · tap a piece to select it, then drag it to move",
  walk: "Left stick or WASD to walk · drag to look around",
};
const MODES: [PlannerMode, string][] = [
  ["plan", "Plan"],
  ["orbit", "3D"],
  ["walk", "Walk"],
];

type Tab = "furnish" | "check" | "room";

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
  const [sheetMin, setSheetMin] = useState(false);
  const [hint, setHint] = useState<string | null>(HINTS.plan);
  const [libError, setLibError] = useState<string | null>(null);

  const ctx = useMemo(() => buildRoomContext(plan, roomKey, doc.closedDoors), [plan, roomKey, doc.closedDoors]);
  const checks = useMemo(() => {
    const m = new Map<string, CheckResult>();
    for (const p of doc.placements) m.set(p.id, check(ctx, doc.placements, p));
    return m;
  }, [ctx, doc.placements]);
  const sel = selected ? doc.placements.find((p) => p.id === selected) : undefined;
  const area = useMemo(() => netFloorArea(plan, roomKey), [plan, roomKey]);
  // Design check: quick while its tab is open, lazier otherwise (it only feeds the score chip then).
  const design = useDesignCheck(ctx, doc.placements, tab === "check" ? 250 : 1200);

  // Latest values for event handlers that outlive a render.
  const latest = useRef({ doc, ctx, sel, commit, undo: ed.undo, mode, shapeEditing: shape.editing });
  useLayoutEffect(() => {
    latest.current = { doc, ctx, sel, commit, undo: ed.undo, mode, shapeEditing: shape.editing };
  });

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
      setHint("3D isn't available in this browser (WebGL is off).");
      return;
    }
    ctrl.current = c;
    setCtrlReady(c);
    const offs = [
      c.on("select", (id) => {
        setSelected(id);
        if (id) {
          setTab("furnish");
          setSheetMin(false);
          panelRef.current?.scrollTo({ top: 0 });
        }
      }),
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
  // The toolbar floats over the top of the canvas: fit the room below it (it wraps on narrow screens).
  useEffect(() => {
    const bar = barRef.current;
    if (!bar || !ctrlReady) return;
    const update = () => ctrlReady.setInsets({ top: bar.offsetTop + bar.offsetHeight, bottom: 0 });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(bar);
    return () => ro.disconnect();
  }, [ctrlReady]);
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
    if (!shape.editing) return;
    setMode("plan");
    setMeasuring(false);
    setSelected(null);
    setSheetMin(false);
    setHint("Editing the shape: tap a wall, door, window or fixture, then drag its handles");
  }, [shape.editing]);
  // Drop a selection whose piece is gone (undo, reload).
  useEffect(() => {
    if (selected && !doc.placements.some((p) => p.id === selected)) setSelected(null);
  }, [doc.placements, selected]);

  /* ---- hint ---- */
  const showHint = useCallback((text: string) => setHint(text), []);
  useEffect(() => {
    if (!hint) return;
    const t = setTimeout(() => setHint(null), window.innerWidth < 640 ? 3500 : 6500);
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
      const placed = auto ? autoPlace(c, d.placements, p, s) : p;
      setPlacements([...d.placements, placed]);
      setSelected(placed.id);
      panelRef.current?.scrollTo({ top: 0 });
    },
    [setPlacements],
  );

  const remove = useCallback(() => {
    const { doc: d, sel: s } = latest.current;
    if (!s) return;
    setPlacements(d.placements.filter((p) => p.id !== s.id));
    setSelected(null);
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

  const toggleStatus = (m: FurnitureModel) => updateModel.mutate({ id: m.id, status: m.status === "own" ? "considering" : "own" });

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
    if (m === "walk") setMeasuring(false);
    showHint(HINTS[m]);
  };
  const toggleMeasure = () => {
    const on = ctrl.current?.toggleMeasure() ?? false;
    showHint(on ? "Tap two points on the floor to measure" : HINTS[mode]);
  };

  const chip = "rounded-[10px] bg-[var(--surface)] shadow-[0_1px_3px_#0002]";
  const loadingLayouts = ed.loading;

  return (
    <div className={`flex h-full min-h-0 flex-col overflow-hidden bg-[var(--bg)] min-[900px]:grid min-[900px]:grid-cols-[minmax(0,1fr)_360px] ${className}`}>
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <div ref={stageRef} className="absolute inset-0" />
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
        <div ref={barRef} className="pointer-events-none absolute inset-x-2.5 top-2.5 flex flex-wrap items-center gap-1.5 min-[640px]:gap-2">
          {/* Phones: the app bar above already shows the room's name (and the area is in the Room tab). */}
          <h1 className={`pointer-events-auto px-3 py-2 text-[13px] font-bold whitespace-nowrap max-[639px]:sr-only min-[900px]:text-[15px] ${chip}`}>
            {name} <small className="font-normal text-[var(--muted)]">· {area.toFixed(1)} m²</small>
          </h1>
          <ScoreChip
            items={design}
            className={`pointer-events-auto max-[639px]:hidden ${chip}`}
            onOpen={() => {
              setTab("check");
              setSheetMin(false);
            }}
          />
          <div role="group" aria-label="View" className={`pointer-events-auto flex p-[3px] ${chip}`}>
            {MODES.map(([m, label]) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => chooseMode(m)}
                className={`min-h-11 cursor-pointer rounded-lg px-2.5 text-sm min-[640px]:px-3 ${mode === m ? "bg-[var(--fg)] text-[var(--bg)]" : "text-[var(--fg)]"}`}
              >
                {label}
              </button>
            ))}
          </div>
          {mode !== "walk" && !shape.editing && (
            <button
              type="button"
              aria-pressed={measuring}
              onClick={toggleMeasure}
              className={`pointer-events-auto min-h-11 cursor-pointer px-3 text-sm ${chip} ${measuring ? "!bg-[#ffe600] text-[#151515]" : "text-[var(--fg)]"}`}
            >
              Measure
            </button>
          )}
          <button
            type="button"
            onClick={ed.undo}
            disabled={!ed.canUndo}
            hidden={shape.editing}
            title="Undo (Ctrl+Z)"
            className={`pointer-events-auto inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1 px-2.5 text-sm text-[var(--fg)] disabled:cursor-default disabled:opacity-40 min-[640px]:px-3 ${chip}`}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 14 4 9l5-5" />
              <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
            </svg>
            <span className="max-[639px]:sr-only">Undo</span>
          </button>
          <SaveChip status={ed.status} className={`pointer-events-auto ${chip}`} />
        </div>

        {ed.conflict && (
          <div role="alert" className={`absolute inset-x-2.5 top-[68px] z-10 flex flex-wrap items-center gap-2 p-3 text-sm ${chip}`}>
            <span className="flex-1">Someone else changed this layout while you were editing.</span>
            <Btn onClick={ed.reloadTheirs}>Reload theirs</Btn>
            <Btn variant="primary" onClick={ed.keepMine}>
              Keep mine (overwrite)
            </Btn>
          </div>
        )}

        <div
          aria-live="polite"
          className={`pointer-events-none absolute bottom-3.5 left-1/2 max-w-[92%] -translate-x-1/2 px-3 py-1.5 text-center text-xs text-[var(--muted)] transition-opacity duration-500 motion-reduce:transition-none min-[640px]:text-[13px] ${chip} ${
            hint ? "opacity-100" : "opacity-0"
          } ${mode === "walk" ? "!left-auto right-2.5 max-w-[calc(100%-170px)] translate-x-0" : ""}`}
        >
          {hint}
        </div>
      </div>

      <aside
        aria-label="Planner panel"
        className={`flex flex-col overflow-hidden border-t border-[var(--line)] bg-[var(--surface)] transition-[height] duration-200 motion-reduce:transition-none min-[900px]:h-auto min-[900px]:border-t-0 min-[900px]:border-l ${
          sheetMin ? "h-[104px]" : "h-[46dvh]"
        }`}
      >
        <button
          type="button"
          onClick={() => setSheetMin((v) => !v)}
          aria-label={sheetMin ? "Expand panel" : "Collapse panel"}
          aria-expanded={!sheetMin}
          className="flex min-h-8 w-full cursor-pointer items-center justify-center min-[900px]:hidden"
        >
          <span className="h-[5px] w-11 rounded-full bg-[var(--field-border)]" />
        </button>
        {shape.editing ? (
          <div className="min-h-0 flex-1 overflow-y-auto px-4" aria-label="Shape editor">
            <ShapePanel editor={shape} roomKey={roomKey} />
          </div>
        ) : (
        <>
        <div role="tablist" aria-label="Panel" className="flex border-b border-[var(--line)]">
          {(
            [
              ["furnish", "Furnish"],
              ["check", "Check"],
              ["room", "Room"],
            ] as [Tab, string][]
          ).map(([t, label]) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => {
                setTab(t);
                setSheetMin(false);
              }}
              className={`min-h-11 flex-1 cursor-pointer border-b-[3px] px-1 py-2.5 font-medium ${tab === t ? "border-[var(--fg)] text-[var(--fg)]" : "border-transparent text-[var(--muted)]"}`}
            >
              {label}
              {t === "check" && design && <TabScore items={design} />}
            </button>
          ))}
        </div>
        <div ref={panelRef} className="min-h-0 flex-1 overflow-y-auto px-4 pt-3.5" role="tabpanel">
          {tab === "furnish" ? (
            <FurnishTab>
              {sel ? (
                <>
                  <PieceEditor
                    ctx={ctx}
                    placements={doc.placements}
                    piece={sel}
                    result={checks.get(sel.id) ?? check(ctx, doc.placements, sel)}
                    models={furniture.data ?? []}
                    onApply={apply}
                    onTurn={turn}
                    onDuplicate={() => add(duplicate(sel), false)}
                    onDelete={remove}
                    onSaveToLibrary={saveToLibrary}
                    savingToLibrary={createModel.isPending || updateModel.isPending}
                  />
                  {libError && (
                    <p role="alert" className="text-[13px] text-[var(--danger)]">
                      {libError}
                    </p>
                  )}
                </>
              ) : loadingLayouts ? (
                <p className="my-1.5 text-[13px] text-[var(--muted)]">Loading the layout…</p>
              ) : doc.placements.length === 0 ? (
                <div className="mt-3 rounded-lg border border-dashed border-[var(--field-border)] p-3 text-[13px] text-[var(--muted)]">
                  The room is empty. Tap <b>Place</b> on one of your pieces or pick a generic piece below; it lands on a free spot and you can drag it.
                </div>
              ) : (
                <p className="my-1.5 text-[13px] text-[var(--muted)]">Tap a piece to select it.</p>
              )}
              <DoorsSection ctx={ctx} closedDoors={doc.closedDoors} onToggle={toggleDoor} />
              <LibrarySection models={furniture.data} onPlace={(m) => add(fromModel(m))} onToggleStatus={toggleStatus} />
              <CatalogSection onAdd={(it: CatalogItem) => add(fromCatalog(it))} />
              <InRoomSection
                placements={doc.placements}
                checks={checks}
                selected={selected}
                onSelect={(id) => {
                  setSelected(id);
                  panelRef.current?.scrollTo({ top: 0 });
                }}
              />
              {ed.layouts && (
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
              )}
            </FurnishTab>
          ) : tab === "check" ? (
            <CheckTab items={design} />
          ) : (
            <ShapeEditContext.Provider value={{ start: shape.start, editing: shape.editing }}>
              <RoomTab
                plan={plan}
                roomKey={roomKey}
                show={show}
                onShow={(s) => setShowState((o) => ({ ...o, ...s }))}
                onClearMeasure={() => ctrl.current?.clearMeasure()}
                onFit={() => ctrl.current?.fit()}
                editShape={editShape}
                roomSettings={roomSettings}
              />
            </ShapeEditContext.Provider>
          )}
        </div>
        </>
        )}
      </aside>
    </div>
  );
}

function SaveChip({ status, className }: { status: ReturnType<typeof useLayoutEditor>["status"]; className: string }) {
  const text =
    status === "saving" ? "Saving…" : status === "pending" ? "Unsaved" : status === "saved" ? "Saved" : status === "conflict" ? "Conflict" : status === "error" ? "Not saved" : null;
  if (!text) return null;
  const color = status === "conflict" || status === "error" ? "text-[var(--danger)]" : "text-[var(--muted)]";
  return (
    <span role="status" className={`px-2.5 py-1.5 text-xs ${color} ${className}`}>
      {text}
    </span>
  );
}
