/**
 * The room planner's three.js scene, without React. Mount it into a container element; React talks to it through
 * the setters below and listens to its events. Ported from the Zimmer 1 artifact's scene code (cameras, controls,
 * picking, drag, labels, walk, measure), generalised to any room of a FloorPlan.
 *
 *   const c = new PlannerController(div, { plan, roomKey, placements, closedDoors });
 *   c.on("select", (id) => …);             // a tap selected a piece (or cleared the selection)
 *   c.on("change", (placements) => …);     // a drag ended and moved something (the dragged piece and its riders)
 *   c.on("drag", (active) => …);           // a drag started / ended (hold the autosave)
 *   c.setPlacements(next); c.setSelected(id); c.setMode("orbit"); c.setShow({ dims: false });
 *   c.dispose();
 *
 * Rebuilds are incremental: room meshes only when the plan, room or closed doors change; a piece only when its
 * own data, warning, selection, base height or rail ends change. Rendering happens on demand (camera moves,
 * changes, walk mode), so an idle planner costs nothing.
 */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { FloorPlan, Placement, Rect } from "../../../shared/plan.ts";
import {
  aabb, buildRoomContext, carry, ceilingIn, check, gaps, inPlacement, isFloorPiece, isFree, isOnFloor, placementZ0, roomFocus, snapToWalls, type CheckResult,
  type RoomContext,
} from "../geometry.ts";
import { roomOpenings } from "../designCheck.ts";
import { buildPiece, disposeGroup, type RailEnd as MeshRailEnd } from "../kinds/index.ts";
import { buildRoomMeshes, createPlannerLights, cutAwayWalls, type RoomLabel, type RoomMeshes } from "../roomMeshes.ts";
import { dimGroup, planViewOf, type PlanView } from "./shapeEditLayer.ts";

export type PlannerMode = "plan" | "orbit" | "walk";
export interface ShowOptions {
  /** Wall dimensions and headroom lines. */
  dims: boolean;
  /** Furniture names in plan view. */
  names: boolean;
  /** The ceiling in 3D view (always shown in walk mode). */
  ceiling: boolean;
}

export interface PlannerControllerOptions {
  plan: FloorPlan;
  roomKey: string;
  placements: readonly Placement[];
  closedDoors: readonly string[];
  selected?: string | null;
  mode?: PlannerMode;
  show?: Partial<ShowOptions>;
}

export interface PlannerEvents {
  select: (id: string | null) => void;
  change: (placements: Placement[], movedId: string) => void;
  drag: (active: boolean) => void;
  measure: (active: boolean) => void;
  /** Plan view was drawn with a new camera or size (the shape editor's overlay follows it). */
  view: () => void;
}

type LabelKind = "dim" | "contour" | "note" | "name" | "clr" | "ms";
interface Label {
  el: HTMLDivElement;
  p: THREE.Vector3;
  kind: LabelKind;
  minor?: boolean;
}

const LABEL_STYLE: Record<LabelKind, string> = {
  dim: "background:#fff;padding:1px 4px;border-radius:4px;border:1px solid #151515;font-variant-numeric:tabular-nums",
  // On a light pill: these sit on parquet, tiles or (dark mode) dark neighbouring floors.
  contour: "color:#5c4d00;background:#fffd;padding:0 3px;border-radius:3px",
  note: "color:#4a4a46;background:#fffd;padding:0 3px;border-radius:3px",
  name: "font-weight:500;text-shadow:0 0 3px #fff,0 0 3px #fff",
  clr: "background:#ffe600;padding:1px 5px;border-radius:4px;font-weight:700;font-variant-numeric:tabular-nums",
  ms: "background:#151515;color:#fff;padding:2px 6px;border-radius:5px;font-weight:700",
};

const ROOM_LAYER: Record<RoomLabel["layer"], LabelKind | null> = { dim: "dim", contour: "contour", note: "note", room: null };

interface PieceEntry {
  key: string;
  group: THREE.Group;
  label: Label;
}

const EYE = 1.62;
const WALK_R = 0.2;
/** Floor pieces at least this tall stop the walker (rugs, low boxes and the like can be stepped over). */
const WALK_STEP_H = 0.3;
const WALK_RING = [[0, 0], [WALK_R, 0], [-WALK_R, 0], [0, WALK_R], [0, -WALK_R], [0.7 * WALK_R, 0.7 * WALK_R], [-0.7 * WALK_R, 0.7 * WALK_R], [0.7 * WALK_R, -0.7 * WALK_R], [-0.7 * WALK_R, -0.7 * WALK_R]] as const;

export class PlannerController {
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly ocam = new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 100);
  private readonly pcam = new THREE.PerspectiveCamera(50, 1, 0.05, 100);
  private readonly wcam = new THREE.PerspectiveCamera(72, 1, 0.05, 60);
  private readonly planControls: OrbitControls;
  private readonly orbitControls: OrbitControls;
  private readonly labelsEl: HTMLDivElement;
  private readonly joyEl: HTMLDivElement;
  private readonly knobEl: HTMLDivElement;
  private readonly furnG = new THREE.Group();
  private readonly clrG = new THREE.Group();
  private readonly measG = new THREE.Group();
  private readonly resizeObserver: ResizeObserver;
  private readonly listeners: { [K in keyof PlannerEvents]: Set<PlannerEvents[K]> } = {
    select: new Set(),
    change: new Set(),
    drag: new Set(),
    measure: new Set(),
    view: new Set(),
  };

  private plan: FloorPlan;
  private roomKey: string;
  private closedDoors: readonly string[];
  private ctx!: RoomContext;
  private placements: Placement[];
  private selected: string | null;
  private mode: PlannerMode;
  private show: ShowOptions;
  private room: RoomMeshes | null = null;
  private insetTop = 0;
  private insetBottom = 0;
  /** The colour scheme the room meshes were built for. */
  private roomDark = false;
  private roomLabels: Label[] = [];
  private pieces = new Map<string, PieceEntry>();
  private checks = new Map<string, CheckResult>();
  private clrLabels: Label[] = [];
  private measLabels: Label[] = [];
  private measuring = false;
  private meas: [number, number, number, number][] = [];
  private mStart: [number, number] | null = null;
  private bounds: Rect = [0, 0, 1, 1];
  /** Shape editor on: furniture dimmed and not pickable, no clearance lines. */
  private shapeEditing = false;

  private dirty = true;
  private syncQueued = false;
  private syncArea: Rect | "all" | null = null;
  private fitCache = new Map<string, { r: CheckResult; baseZ: number }>();
  private raf = 0;
  private last = performance.now();
  private disposed = false;
  private width = 1;
  private height = 1;

  // pointer state
  private ray = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private hit = new THREE.Vector3();
  private down: { x: number; y: number } | null = null;
  private pend: string | null = null;
  private drag: { id: string; ox: number; oy: number; moved: boolean; base: Placement[]; riders: (p: Placement) => Placement[]; start: Placement } | null = null;
  private look: { x: number; y: number; id: number } | null = null;

  // walk state
  private walk = { x: 0, y: 0, yaw: 0, pitch: 0.02 };
  private walkPlaced = false;
  private keys = new Set<string>();
  private joy = { x: 0, y: 0, id: null as number | null };

  private mql: MediaQueryList | null = null;

  constructor(container: HTMLElement, opts: PlannerControllerOptions) {
    this.container = container;
    this.plan = opts.plan;
    this.roomKey = opts.roomKey;
    this.closedDoors = opts.closedDoors;
    this.placements = [...opts.placements];
    this.selected = opts.selected ?? null;
    this.mode = opts.mode ?? "plan";
    this.show = { dims: true, names: true, ceiling: false, ...opts.show };

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    const small = Math.min(window.innerWidth, window.innerHeight) < 600;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, small ? 1.75 : 2));
    const cv = this.renderer.domElement;
    cv.style.cssText = "display:block;width:100%;height:100%;touch-action:none;outline:none";
    cv.setAttribute("aria-label", "Room plan. Tap a piece to select it, then drag it.");
    cv.setAttribute("role", "img");
    container.append(cv);

    this.labelsEl = document.createElement("div");
    this.labelsEl.style.cssText = "position:absolute;inset:0;pointer-events:none;overflow:hidden;font:11.5px/1.2 system-ui,sans-serif;color:#151515";
    this.labelsEl.setAttribute("aria-hidden", "true");
    container.append(this.labelsEl);

    this.joyEl = document.createElement("div");
    this.joyEl.style.cssText = "position:absolute;left:22px;bottom:max(22px,env(safe-area-inset-bottom));z-index:2;width:120px;height:120px;border-radius:50%;background:#0002;border:2px solid #fff8;display:none;touch-action:none;user-select:none;-webkit-user-select:none";
    this.joyEl.setAttribute("aria-label", "Walk joystick");
    this.knobEl = document.createElement("div");
    this.knobEl.style.cssText = "position:absolute;left:38px;top:38px;width:44px;height:44px;border-radius:50%;background:#fffd;box-shadow:0 1px 4px #0004;pointer-events:none";
    this.joyEl.append(this.knobEl);
    container.append(this.joyEl);

    this.scene.add(createPlannerLights(), this.furnG, this.clrG, this.measG);
    this.applyBackground();
    if (typeof window.matchMedia === "function") {
      this.mql = window.matchMedia("(prefers-color-scheme: dark)");
      this.mql.addEventListener("change", this.applyBackground);
    }

    this.planControls = new OrbitControls(this.ocam, cv);
    this.planControls.enableRotate = false;
    this.planControls.screenSpacePanning = true;
    this.planControls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    this.planControls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN };
    this.planControls.minZoom = 0.6;
    this.planControls.maxZoom = 6;
    this.planControls.addEventListener("change", this.markDirty);

    this.orbitControls = new OrbitControls(this.pcam, cv);
    this.orbitControls.enableDamping = true;
    this.orbitControls.maxPolarAngle = Math.PI * 0.49;
    this.orbitControls.minDistance = 2;
    this.orbitControls.maxDistance = 20;
    this.orbitControls.addEventListener("change", this.markDirty);

    cv.addEventListener("pointerdown", this.onDown, { capture: true });
    cv.addEventListener("pointermove", this.onMove);
    cv.addEventListener("pointerup", this.onUp);
    cv.addEventListener("pointercancel", this.onUp);
    this.joyEl.addEventListener("pointerdown", this.onJoyDown);
    this.joyEl.addEventListener("pointermove", this.onJoyMove);
    this.joyEl.addEventListener("pointerup", this.onJoyUp);
    this.joyEl.addEventListener("pointercancel", this.onJoyUp);
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);

    this.rebuildRoom();
    this.resize();
    this.fit();
    this.applyMode();
    this.syncPieces();
    this.raf = requestAnimationFrame(this.frame);
  }

  /* ---------------------------------------------------------------------------------------------------------- */
  /* Public API                                                                                                   */
  /* ---------------------------------------------------------------------------------------------------------- */

  on<K extends keyof PlannerEvents>(event: K, fn: PlannerEvents[K]): () => void {
    this.listeners[event].add(fn);
    return () => this.listeners[event].delete(fn);
  }

  /** New plan and/or room: rebuilds the room meshes and re-fits the view when the room changed. */
  setPlan(plan: FloorPlan, roomKey = this.roomKey): void {
    if (plan === this.plan && roomKey === this.roomKey) return;
    const roomChanged = roomKey !== this.roomKey;
    this.plan = plan;
    this.roomKey = roomKey;
    this.rebuildRoom();
    if (roomChanged) this.fit();
    this.syncPieces();
  }

  setPlacements(placements: readonly Placement[]): void {
    if (this.drag) return; // the drag owns the placements until it ends
    if (placements === this.placements) return;
    this.placements = [...placements];
    if (this.selected && !this.placements.some((p) => p.id === this.selected)) this.selected = null;
    this.queueSync();
  }

  setSelected(id: string | null): void {
    if (id === this.selected) return;
    this.selected = id;
    this.queueSync();
  }

  setClosedDoors(ids: readonly string[]): void {
    if (ids.length === this.closedDoors.length && ids.every((d) => this.closedDoors.includes(d))) return;
    this.closedDoors = ids;
    this.rebuildRoom();
    this.syncPieces();
  }

  setMode(mode: PlannerMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    if (mode === "walk" && this.measuring) this.toggleMeasure();
    if (mode === "walk") this.enterWalk();
    this.applyMode();
    this.syncPieces();
  }

  getMode(): PlannerMode {
    return this.mode;
  }

  setShow(show: Partial<ShowOptions>): void {
    this.show = { ...this.show, ...show };
    this.applyMode();
  }

  /** Measure tool: tap two floor points per measurement. Returns whether it is now on. */
  toggleMeasure(): boolean {
    this.measuring = !this.measuring;
    this.mStart = null;
    this.drawMeasure();
    for (const fn of this.listeners.measure) fn(this.measuring);
    return this.measuring;
  }

  clearMeasure(): void {
    this.meas = [];
    this.mStart = null;
    this.drawMeasure();
  }

  /** Pixels covered by the page's toolbar (top) and bottom sheet; plan and 3D fit the room between them. */
  setInsets({ top, bottom }: { top: number; bottom: number }): void {
    const t = Math.max(0, Math.round(top));
    const b = Math.max(0, Math.round(bottom));
    if (t === this.insetTop && b === this.insetBottom) return;
    this.insetTop = t;
    this.insetBottom = b;
    this.resize();
  }

  /** Resets the view to the whole room (plan zoom 1, orbit camera at its start). */
  fit(): void {
    const [x0, y0, x1, y1] = this.bounds;
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const span = Math.max(x1 - x0, y1 - y0);
    this.ocam.position.set(cx, 40, cy + 0.001);
    this.ocam.zoom = 1;
    this.ocam.updateProjectionMatrix();
    this.planControls.target.set(cx, 0, cy);
    this.planControls.update();
    this.pcam.position.set(cx + span * 0.25, span * 1.1, cy + span * 1.05);
    this.orbitControls.target.set(cx, 0, cy);
    this.orbitControls.update();
    this.dirty = true;
  }

  /** The canvas (the shape editor listens to taps on it). */
  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  /** Plan → screen transform of the plan view (CSS pixels of the container), or null in 3D / walk. */
  planView(): PlanView | null {
    return this.mode === "plan" ? planViewOf(this.ocam, this.width, this.height) : null;
  }

  /** Shape editing: dims the furniture, stops picking it and hides clearance lines. */
  setShapeEditing(on: boolean): void {
    if (on === this.shapeEditing) return;
    this.shapeEditing = on;
    if (on && this.measuring) this.toggleMeasure();
    for (const e of this.pieces.values()) e.key = ""; // rebuild every piece with / without dimming
    this.queueSync();
  }

  /** Warning results of the last sync, by placement id. */
  getChecks(): ReadonlyMap<string, CheckResult> {
    return this.checks;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    this.mql?.removeEventListener("change", this.applyBackground);
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    this.planControls.dispose();
    this.orbitControls.dispose();
    for (const e of this.pieces.values()) disposeGroup(e.group);
    this.pieces.clear();
    this.disposeRoom();
    disposeGroup(this.clrG);
    disposeGroup(this.measG);
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.labelsEl.remove();
    this.joyEl.remove();
    for (const s of Object.values(this.listeners)) s.clear();
  }

  /* ---------------------------------------------------------------------------------------------------------- */
  /* Building                                                                                                     */
  /* ---------------------------------------------------------------------------------------------------------- */

  private markDirty = () => {
    this.dirty = true;
  };

  private applyBackground = () => {
    const css = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
    const dark = this.mql?.matches ?? false;
    let c: THREE.Color;
    try {
      c = new THREE.Color(css || (dark ? "#1a1917" : "#ecebe7"));
    } catch {
      c = new THREE.Color(dark ? 0x1a1917 : 0xecebe7);
    }
    this.scene.background = c;
    // Neighbouring floors and dimension lines follow the colour scheme (after the first build).
    if (this.room && this.roomDark !== dark) {
      this.rebuildRoom();
      this.queueSync();
    }
    this.dirty = true;
  };

  private emit<K extends keyof PlannerEvents>(event: K, ...args: Parameters<PlannerEvents[K]>) {
    for (const fn of this.listeners[event]) (fn as (...a: Parameters<PlannerEvents[K]>) => void)(...args);
  }

  private label(kind: LabelKind, text: string, p: THREE.Vector3, minor?: boolean): Label {
    const el = document.createElement("div");
    el.textContent = text;
    el.style.cssText = `position:absolute;left:0;top:0;white-space:nowrap;will-change:transform;${LABEL_STYLE[kind]}`;
    this.labelsEl.append(el);
    return { el, p, kind, minor };
  }

  private disposeRoom() {
    if (!this.room) return;
    for (const g of [this.room.room, this.room.ceiling, this.room.slope, this.room.contours, this.room.dims]) {
      disposeGroup(g);
      g.removeFromParent();
    }
    for (const l of this.roomLabels) l.el.remove();
    this.roomLabels = [];
    this.room = null;
  }

  private rebuildRoom() {
    this.disposeRoom();
    this.ctx = buildRoomContext(this.plan, this.roomKey, this.closedDoors);
    this.roomDark = this.mql?.matches ?? false;
    const rm = buildRoomMeshes(this.plan, { focus: this.roomKey, closedDoors: this.closedDoors, dark: this.roomDark });
    this.room = rm;
    this.bounds = rm.bounds;
    this.scene.add(rm.room, rm.slope, rm.contours, rm.dims, rm.ceiling);
    for (const l of rm.labels) {
      const kind = ROOM_LAYER[l.layer];
      if (kind) this.roomLabels.push(this.label(kind, l.text, l.at, l.minor));
    }
    this.applyMode();
    this.dirty = true;
  }

  /**
   * Queues a furniture sync for the next frame. `area`: only pieces whose footprint touches it need new checks
   * (a drag); without it every piece is checked again.
   */
  private queueSync(area?: Rect) {
    if (!area) this.syncArea = "all";
    else if (this.syncArea !== "all") {
      const a = this.syncArea;
      this.syncArea = a ? [Math.min(a[0], area[0]), Math.min(a[1], area[1]), Math.max(a[2], area[2]), Math.max(a[3], area[3])] : area;
    }
    if (this.syncQueued) return;
    this.syncQueued = true;
    this.dirty = true;
  }

  /** Brings furniture meshes, name labels and clearance lines in line with the placements. */
  private syncPieces() {
    this.syncQueued = false;
    const area = this.syncArea;
    this.syncArea = null;
    const ctx = this.ctx;
    const all = this.placements;
    const seen = new Set<string>();
    const prevFit = this.fitCache;
    this.fitCache = new Map();
    this.checks = new Map();
    for (const p of all) {
      const b = aabb(p);
      const reuse = area !== "all" && prevFit.get(p.id);
      const near = area === "all" || !area || (b[0] < area[2] + 0.05 && b[2] > area[0] - 0.05 && b[1] < area[3] + 0.05 && b[3] > area[1] - 0.05);
      const f = reuse && !near ? reuse : { r: check(ctx, all, p), baseZ: placementZ0(ctx, all, p) };
      this.fitCache.set(p.id, f);
      const { r, baseZ } = f;
      this.checks.set(p.id, r);
      const hl = r.bad ? "bad" : r.mid ? "mid" : "none";
      const ends: MeshRailEnd[] | undefined = r.ends?.map((e) => ({ m: e.mode, t: e.ahead, sd: e.side, sdir: e.sideDir, sz: e.surfaceZ }));
      const sel = p.id === this.selected;
      const key = JSON.stringify([p, hl, sel, Math.round(baseZ * 1000), ends]);
      seen.add(p.id);
      const old = this.pieces.get(p.id);
      const labelAt = new THREE.Vector3(p.x, baseZ + Math.max(p.h, 0.02), p.y);
      if (old && old.key === key) continue;
      if (old) {
        disposeGroup(old.group);
        old.group.removeFromParent();
      }
      const group = buildPiece(p, { highlight: hl, selected: sel, baseZ, ctx: ends ? { ends } : undefined });
      if (this.shapeEditing) dimGroup(group);
      this.furnG.add(group);
      let label = old?.label;
      if (label) {
        label.el.textContent = p.name;
        label.p.copy(labelAt);
      } else label = this.label("name", p.name, labelAt);
      this.pieces.set(p.id, { key, group, label });
    }
    for (const [id, e] of this.pieces) {
      if (seen.has(id)) continue;
      disposeGroup(e.group);
      e.group.removeFromParent();
      e.label.el.remove();
      this.pieces.delete(id);
    }
    this.drawGaps();
    this.dirty = true;
  }

  private drawGaps() {
    disposeGroup(this.clrG);
    for (const l of this.clrLabels) l.el.remove();
    this.clrLabels = [];
    const sel = this.selected && !this.shapeEditing ? this.placements.find((p) => p.id === this.selected) : undefined;
    if (!sel) return;
    const g = gaps(this.ctx, this.placements, sel);
    const mat = new THREE.LineBasicMaterial({ color: 0xb39500 });
    for (const [k, gap] of Object.entries(g)) {
      if (gap.dist < 0.004) continue;
      const dx = k === "W" ? -1 : k === "E" ? 1 : 0;
      const dy = k === "N" ? -1 : k === "S" ? 1 : 0;
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(gap.x, 0.03, gap.y),
        new THREE.Vector3(gap.x + dx * gap.dist, 0.03, gap.y + dy * gap.dist),
      ]);
      this.clrG.add(new THREE.Line(geo, mat));
      this.clrLabels.push(this.label("clr", `${Math.round(gap.dist * 100)} cm`, new THREE.Vector3(gap.x + (dx * gap.dist) / 2, 0.03, gap.y + (dy * gap.dist) / 2)));
    }
  }

  private drawMeasure() {
    disposeGroup(this.measG);
    for (const l of this.measLabels) l.el.remove();
    this.measLabels = [];
    const k = new THREE.LineBasicMaterial({ color: 0x111111 });
    const dotMat = new THREE.MeshBasicMaterial({ color: 0x111111 });
    const dot = (x: number, y: number) => {
      const s = new THREE.Mesh(new THREE.CircleGeometry(0.035, 16), dotMat);
      s.rotation.x = -Math.PI / 2;
      s.position.set(x, 0.035, y);
      this.measG.add(s);
    };
    for (const m of this.meas) {
      const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(m[0], 0.034, m[1]), new THREE.Vector3(m[2], 0.034, m[3])]);
      this.measG.add(new THREE.Line(geo, k));
      dot(m[0], m[1]);
      dot(m[2], m[3]);
      this.measLabels.push(this.label("ms", `${Math.round(Math.hypot(m[2] - m[0], m[3] - m[1]) * 100)} cm`, new THREE.Vector3((m[0] + m[2]) / 2, 0.034, (m[1] + m[3]) / 2)));
    }
    if (this.mStart) dot(this.mStart[0], this.mStart[1]);
    this.dirty = true;
  }

  private applyMode() {
    const m = this.mode;
    this.planControls.enabled = m === "plan";
    this.orbitControls.enabled = m === "orbit";
    this.joyEl.style.display = m === "walk" ? "block" : "none";
    if (this.room) {
      this.room.ceiling.visible = m === "walk" || (m === "orbit" && this.show.ceiling);
      this.room.dims.visible = this.show.dims && m !== "walk";
      this.room.contours.visible = this.show.dims && m !== "walk";
      cutAwayWalls(this.room.walls, m === "orbit" ? this.pcam.position : null);
    }
    this.clrG.visible = m !== "walk";
    this.measG.visible = m !== "walk";
    this.renderer.domElement.style.cursor = m === "walk" ? "grab" : "";
    this.dirty = true;
  }

  private camera(): THREE.Camera {
    return this.mode === "plan" ? this.ocam : this.mode === "walk" ? this.wcam : this.pcam;
  }

  private resize() {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.width = w;
    this.height = h;
    this.renderer.setSize(w, h, false);
    // The toolbar and the bottom sheet cover parts of the canvas: plan and 3D centre the room in what's left.
    const inset = Math.min(this.insetTop, h * 0.4);
    const insetB = Math.min(this.insetBottom, h * 0.5);
    this.pcam.aspect = this.wcam.aspect = w / h;
    const shift = (insetB - inset) / 2;
    if (shift !== 0) this.pcam.setViewOffset(w, h, 0, shift, w, h);
    else this.pcam.clearViewOffset();
    this.pcam.updateProjectionMatrix();
    this.wcam.updateProjectionMatrix();
    const [x0, y0, x1, y1] = this.bounds;
    const bw = x1 - x0 + 3.1;
    const bh = y1 - y0 + 2.6;
    const vh = Math.max(1, h - inset - insetB);
    const a = w / vh;
    const hh = bw / a > bh ? bw / a / 2 : bh / 2;
    const perPx = (2 * hh) / vh;
    this.ocam.left = (-perPx * w) / 2;
    this.ocam.right = (perPx * w) / 2;
    this.ocam.top = perPx * (inset + vh / 2);
    this.ocam.bottom = this.ocam.top - perPx * h;
    this.ocam.updateProjectionMatrix();
    this.dirty = true;
  }

  /* ---------------------------------------------------------------------------------------------------------- */
  /* Frame                                                                                                        */
  /* ---------------------------------------------------------------------------------------------------------- */

  private frame = (t: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.05, (t - this.last) / 1000);
    this.last = t;
    if (this.syncQueued) this.syncPieces();
    if (this.mode === "walk") {
      this.stepWalk(dt);
      this.dirty = true;
    }
    if (this.mode === "orbit" && this.orbitControls.update()) this.dirty = true;
    if (!this.dirty) return;
    this.dirty = false;
    if (this.mode === "orbit" && this.room) cutAwayWalls(this.room.walls, this.pcam.position);
    const cam = this.camera();
    this.renderer.render(this.scene, cam);
    this.placeLabels(cam);
    if (this.mode === "plan") this.emit("view");
  };

  private V = new THREE.Vector3();
  private placeLabels(cam: THREE.Camera) {
    const m = this.mode;
    const hideMinor = this.width < 640 && !(m === "plan" && this.ocam.zoom > 1.5);
    const place = (l: Label, visible: boolean) => {
      if (visible) {
        this.V.copy(l.p).project(cam);
        visible = this.V.z <= 1 && this.V.z >= -1;
      }
      if (!visible) {
        if (l.el.style.display !== "none") l.el.style.display = "none";
        return;
      }
      if (l.el.style.display === "none") l.el.style.display = "";
      const x = ((this.V.x + 1) / 2) * this.width;
      const y = ((1 - this.V.y) / 2) * this.height;
      l.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%)`;
    };
    for (const l of this.roomLabels) {
      const on = m !== "walk" && !(l.minor && hideMinor) && (l.kind === "note" || this.show.dims);
      place(l, on);
    }
    // The selected piece's clearance labels sit on its name: its name is in the panel, so drop the label then.
    const clr = this.clrLabels.length > 0;
    for (const [id, e] of this.pieces) place(e.label, this.show.names && m === "plan" && !this.shapeEditing && !(clr && id === this.selected));
    for (const l of this.clrLabels) place(l, m !== "walk");
    for (const l of this.measLabels) place(l, m !== "walk");
  }

  /* ---------------------------------------------------------------------------------------------------------- */
  /* Pointer                                                                                                      */
  /* ---------------------------------------------------------------------------------------------------------- */

  private setRay(e: PointerEvent) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.camera());
  }

  private floorPoint(): [number, number] | null {
    return this.ray.ray.intersectPlane(this.floorPlane, this.hit) ? [this.hit.x, this.hit.z] : null;
  }

  private pickPiece(): string | null {
    const hits = this.ray.intersectObjects(this.furnG.children, true);
    for (const h of hits) {
      // Only solid surfaces count: edge lines would be hit from up to a metre away (Raycaster's line threshold).
      if (!(h.object as THREE.Mesh).isMesh) continue;
      let o: THREE.Object3D | null = h.object;
      while (o && o.userData.placementId == null) o = o.parent;
      if (o) return o.userData.placementId as string;
    }
    return null;
  }

  private onDown = (e: PointerEvent) => {
    this.down = { x: e.clientX, y: e.clientY };
    if (this.mode === "walk") {
      this.look = { x: e.clientX, y: e.clientY, id: e.pointerId };
      return;
    }
    this.setRay(e);
    if (this.measuring) {
      const p = this.floorPoint();
      if (p) {
        const q: [number, number] = [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100];
        if (!this.mStart) this.mStart = q;
        else {
          this.meas.push([...this.mStart, ...q]);
          this.mStart = null;
        }
        this.drawMeasure();
      }
      this.planControls.enabled = this.orbitControls.enabled = false;
      return;
    }
    const id = this.shapeEditing ? null : this.pickPiece();
    this.pend = null;
    if (!id) return;
    if (id === this.selected) {
      const f = this.placements.find((p) => p.id === id)!;
      const p = this.floorPoint() ?? [f.x, f.y];
      this.drag = { id, ox: p[0] - f.x, oy: p[1] - f.y, moved: false, base: this.placements, riders: carry(this.ctx, this.placements, f), start: f };
      this.planControls.enabled = this.orbitControls.enabled = false;
      this.renderer.domElement.setPointerCapture(e.pointerId);
    } else this.pend = id;
  };

  private onMove = (e: PointerEvent) => {
    if (this.look && this.look.id === e.pointerId) {
      this.walk.yaw -= (e.clientX - this.look.x) * 0.005;
      this.walk.pitch = Math.max(-1.2, Math.min(1.2, this.walk.pitch - (e.clientY - this.look.y) * 0.004));
      this.look.x = e.clientX;
      this.look.y = e.clientY;
      this.dirty = true;
      return;
    }
    const d = this.drag;
    if (!d) return;
    this.setRay(e);
    const p = this.floorPoint();
    if (!p) return;
    const x = Math.round((p[0] - d.ox) * 100) / 100;
    const y = Math.round((p[1] - d.oy) * 100) / 100;
    if (!d.moved) {
      if (x === d.start.x && y === d.start.y) return;
      d.moved = true;
      this.emit("drag", true);
    }
    const snapped = snapToWalls(this.ctx, d.base, { ...d.start, x, y });
    const prev = this.placements;
    this.placements = d.riders(snapped);
    // Only pieces near the old and new footprints of what moved need new checks.
    let area: Rect | null = null;
    for (let i = 0; i < this.placements.length; i++) {
      const a = this.placements[i]!;
      const o = prev[i];
      if (o === a) continue;
      for (const q of o ? [a, o] : [a]) {
        const b = aabb(q);
        area = area ? [Math.min(area[0], b[0]), Math.min(area[1], b[1]), Math.max(area[2], b[2]), Math.max(area[3], b[3])] : b;
      }
    }
    if (area) this.queueSync(area);
  };

  private onUp = (e: PointerEvent) => {
    this.look = null;
    const d = this.drag;
    if (d) {
      this.drag = null;
      if (this.renderer.domElement.hasPointerCapture(e.pointerId)) this.renderer.domElement.releasePointerCapture(e.pointerId);
      if (d.moved) {
        this.syncPieces();
        this.emit("change", this.placements, d.id);
        this.emit("drag", false);
      }
    } else if (this.down && this.mode !== "walk" && !this.measuring && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) < 5) {
      if (this.pend) this.select(this.pend);
      else if (this.selected && !this.shapeEditing) this.select(null);
    }
    this.pend = null;
    this.down = null;
    this.planControls.enabled = this.mode === "plan";
    this.orbitControls.enabled = this.mode === "orbit";
  };

  private select(id: string | null) {
    this.selected = id;
    this.queueSync();
    this.emit("select", id);
  }

  /* ---------------------------------------------------------------------------------------------------------- */
  /* Walk                                                                                                         */
  /* ---------------------------------------------------------------------------------------------------------- */

  /** The walker (a 20 cm disc) fits at (x, y): on free floor and clear of floor pieces taller than WALK_STEP_H. */
  private walkable(x: number, y: number): boolean {
    if (!WALK_RING.every(([a, b]) => isFree(this.ctx, x + a, y + b))) return false;
    return !this.placements.some((p) => {
      if (!isFloorPiece(p) || p.h < WALK_STEP_H) return false;
      const b = aabb(p);
      if (x < b[0] - WALK_R || x > b[2] + WALK_R || y < b[1] - WALK_R || y > b[3] + WALK_R) return false;
      return WALK_RING.some(([a, c]) => inPlacement(p, x + a, y + c));
    });
  }

  /** Eye-level line of sight at (x, y): on the floor and not inside a tall fixture (curtain, post…) or tall piece. */
  private seeThrough(x: number, y: number): boolean {
    if (!isOnFloor(this.ctx, x, y)) return false;
    const hit = (r: Rect) => x > r[0] && x < r[2] && y > r[1] && y < r[3];
    if (this.ctx.fixtures.some((f) => f.solid && f.z1 > 1.4 && f.z0 < 1.4 && hit(f.rect))) return false;
    return !this.placements.some((p) => isFloorPiece(p) && p.h > 1.4 && inPlacement(p, x, y));
  }

  /**
   * The look direction (walk yaw) from (x, y) with the most open view, and its score: the clear sightline averaged over a ~50°
   * field of view, plus a bonus for a window in sight. `inward`: only directions into the room from a door.
   */
  private bestView(x: number, y: number, inward?: readonly [number, number]): { yaw: number; score: number } {
    const N = 72;
    const dir = (yaw: number) => [-Math.sin(yaw), -Math.cos(yaw)] as const;
    const dist: number[] = [];
    for (let i = 0; i < N; i++) {
      const [dx, dy] = dir((i / N) * Math.PI * 2);
      let d = 0;
      while (d < 8 && this.seeThrough(x + dx * (d + 0.1), y + dy * (d + 0.1))) d += 0.1;
      dist.push(d);
    }
    const windows = roomOpenings(this.ctx).filter((o) => o.kind === "window");
    let best = 0;
    let bestScore = -Infinity;
    for (let i = 0; i < N; i++) {
      const yaw = (i / N) * Math.PI * 2;
      const [dx, dy] = dir(yaw);
      if (inward && dx * inward[0] + dy * inward[1] < 0.3) continue;
      let sum = 0;
      for (let k = -5; k <= 5; k++) sum += dist[(i + k + N) % N]!;
      let score = sum / 11;
      for (const w of windows) {
        const wx = w.center[0] - x;
        const wy = w.center[1] - y;
        const len = Math.hypot(wx, wy);
        const cos = (wx * dx + wy * dy) / (len || 1);
        // In view (within ~25°) and not hidden behind a curtain, post or wardrobe.
        if (cos > Math.cos((25 * Math.PI) / 180) && dist[i]! >= len * cos - 0.3) score += 2.5 * cos;
      }
      if (score > bestScore) {
        bestScore = score;
        best = yaw;
      }
    }
    return { yaw: best, score: bestScore };
  }

  /**
   * Start walking just inside the door with the best view (open doors preferred), looking towards the most open part of the room (and its
   * window); keep the spot if it's still fine.
   */
  private enterWalk() {
    if (this.walkPlaced && this.walkable(this.walk.x, this.walk.y)) return;
    const [x0, y0, x1, y1] = this.ctx.bounds;
    const [cx, cy] = roomFocus(this.ctx);
    // The first walkable spot inside each door; the one with the most open view wins. Doors into the room's main
    // part (its largest rectangle) get a head start, and so do doors in use: you'd rather not start in an alcove.
    const main = this.ctx.rects.toSorted((a, b) => (b[2] - b[0]) * (b[3] - b[1]) - (a[2] - a[0]) * (a[3] - a[1]))[0];
    const inMain = (x: number, y: number) => !!main && x >= main[0] && x <= main[2] && y >= main[1] && y <= main[3];
    let pick: { x: number; y: number; yaw: number; score: number } | null = null;
    for (const d of roomOpenings(this.ctx).filter((o) => o.kind === "door")) {
      spots: for (const k of [0.5, 0.7, 0.9, 1.2, 1.5]) {
        for (const s of [0, 0.2, -0.2, 0.4, -0.4]) {
          // k into the room, s along the wall (the inward normal turned 90°).
          const x = d.center[0] + d.inward[0] * k - d.inward[1] * s;
          const y = d.center[1] + d.inward[1] * k + d.inward[0] * s;
          if (!this.walkable(x, y)) continue;
          const v = this.bestView(x, y, d.inward);
          const score = v.score + (d.closed ? 0 : 0.5) + (inMain(x, y) ? 1.5 : 0);
          if (!pick || score > pick.score) pick = { x, y, yaw: v.yaw, score };
          break spots;
        }
      }
    }
    if (pick) {
      this.walk = { x: pick.x, y: pick.y, yaw: pick.yaw, pitch: 0.02 };
      this.walkPlaced = true;
      return;
    }
    // No usable door: the walkable spot nearest to the room's focus, on a 10 cm grid.
    let best: [number, number] = [cx, cy];
    let bd = Infinity;
    for (let y = y0 + 0.25; y < y1; y += 0.1) {
      for (let x = x0 + 0.25; x < x1; x += 0.1) {
        const d = Math.hypot(x - cx, y - cy);
        if (d < bd && this.walkable(x, y)) {
          bd = d;
          best = [x, y];
        }
      }
    }
    this.walk = { x: best[0], y: best[1], yaw: this.bestView(best[0], best[1]).yaw, pitch: 0.02 };
    this.walkPlaced = true;
  }

  private stepWalk(dt: number) {
    const k = this.keys;
    const f = -this.joy.y + (k.has("w") || k.has("arrowup") ? 1 : 0) - (k.has("s") || k.has("arrowdown") ? 1 : 0);
    const s = this.joy.x + (k.has("d") ? 1 : 0) - (k.has("a") ? 1 : 0);
    if (k.has("arrowleft")) this.walk.yaw += 1.8 * dt;
    if (k.has("arrowright")) this.walk.yaw -= 1.8 * dt;
    const sp = 1.3 * dt;
    const fx = -Math.sin(this.walk.yaw);
    const fy = -Math.cos(this.walk.yaw);
    const dx = (fx * f - fy * s) * sp;
    const dy = (fy * f + fx * s) * sp;
    // Stuck (a piece was placed on the walker)? Let them walk out.
    const stuck = (dx || dy) && !this.walkable(this.walk.x, this.walk.y);
    const ok = (x: number, y: number) => (stuck ? isFree(this.ctx, x, y) : this.walkable(x, y));
    if (dx && ok(this.walk.x + dx, this.walk.y)) this.walk.x += dx;
    if (dy && ok(this.walk.x, this.walk.y + dy)) this.walk.y += dy;
    const eye = Math.min(EYE, ceilingIn(this.ctx, this.walk.x, this.walk.y) - 0.12);
    this.wcam.position.set(this.walk.x, Math.max(0.5, eye), this.walk.y);
    this.wcam.rotation.order = "YXZ";
    this.wcam.rotation.y = this.walk.yaw;
    this.wcam.rotation.x = this.walk.pitch;
  }

  private onJoyDown = (e: PointerEvent) => {
    this.joy.id = e.pointerId;
    this.joyEl.setPointerCapture(e.pointerId);
    this.onJoyMove(e);
  };

  private onJoyMove = (e: PointerEvent) => {
    if (e.pointerId !== this.joy.id) return;
    const r = this.joyEl.getBoundingClientRect();
    let dx = e.clientX - r.left - r.width / 2;
    let dy = e.clientY - r.top - r.height / 2;
    const l = Math.hypot(dx, dy);
    if (l > 45) {
      dx *= 45 / l;
      dy *= 45 / l;
    }
    this.joy.x = dx / 45;
    this.joy.y = dy / 45;
    this.knobEl.style.left = `${38 + dx}px`;
    this.knobEl.style.top = `${38 + dy}px`;
  };

  private onJoyUp = () => {
    this.joy = { x: 0, y: 0, id: null };
    this.knobEl.style.left = "38px";
    this.knobEl.style.top = "38px";
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (this.mode !== "walk") return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
    const key = e.key.toLowerCase();
    if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key)) {
      this.keys.add(key);
      if (key.startsWith("arrow")) e.preventDefault();
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.key.toLowerCase());
  };

  private onBlur = () => {
    this.keys.clear();
  };
}
