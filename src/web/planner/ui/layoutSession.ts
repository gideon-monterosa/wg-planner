/**
 * The working copy of a room's active layout, without React: placements and closed doors, an undo stack (60
 * steps) and the autosave (1 s after the last change, not during a drag, 409 → conflict). A room without a
 * layout gets "My layout" (active) on its first change. React reads it with useSyncExternalStore.
 */
import type { Layout, Placement } from "../../../shared/plan.ts";
import { Autosaver, type AutosaverOptions, type SaveStatus } from "./autosave.ts";
import { UndoStack } from "./undo.ts";

export interface LayoutDoc {
  placements: Placement[];
  closedDoors: string[];
}

export interface SessionState {
  doc: LayoutDoc;
  canUndo: boolean;
  status: SaveStatus;
  /** The server's layout when a save hit a version conflict. */
  conflict: Layout | null;
}

export interface SessionApi {
  save: (input: { id: number; placements: Placement[]; closedDoors: string[]; version: number }) => Promise<Layout>;
  create: (input: { roomId: number; name: string; placements: Placement[]; closedDoors: string[] }) => Promise<Layout>;
  /** The server's current layout if `err` is a 409 conflict. */
  conflictOf: (err: unknown) => Layout | undefined;
}

export const EMPTY_DOC: LayoutDoc = { placements: [], closedDoors: [] };

/** The layout a room edits: the active one, else the first. */
export const activeLayout = (layouts: readonly Layout[] | undefined) => layouts?.find((l) => l.isActive) ?? layouts?.[0];

export class LayoutSession {
  private state: SessionState = { doc: EMPTY_DOC, canUndo: false, status: "idle", conflict: null };
  private readonly listeners = new Set<() => void>();
  private readonly undoStack = new UndoStack<LayoutDoc>(60);
  private readonly saver: Autosaver<LayoutDoc>;
  private readonly roomId: number;
  private api: SessionApi | null = null;
  private creating: Promise<Layout> | null = null;
  /** The layout being edited (null: none yet) and the server version the doc is based on. */
  layoutId: number | null = null;
  version = 0;

  constructor(roomId: number, opts: Pick<AutosaverOptions<LayoutDoc>, "delay" | "setTimer" | "clearTimer"> = {}) {
    this.roomId = roomId;
    this.saver = new Autosaver<LayoutDoc>({ delay: 1000, ...opts, onStatus: (status) => this.set({ status }), save: (v) => this.save(v) });
  }

  setApi(api: SessionApi): void {
    this.api = api;
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getState = (): SessionState => this.state;

  private set(patch: Partial<SessionState>) {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }

  private async save(value: LayoutDoc): Promise<"saved" | "conflict"> {
    const api = this.api;
    if (!api) throw new Error("No API");
    if (this.layoutId == null) {
      // First change in a room without layouts: create "My layout" (the server makes the first one active).
      this.creating ??= api.create({ roomId: this.roomId, name: "My layout", ...value });
      try {
        const l = await this.creating;
        this.layoutId = l.id;
        this.version = l.version;
      } finally {
        this.creating = null;
      }
      return "saved";
    }
    try {
      const l = await api.save({ id: this.layoutId, ...value, version: this.version });
      this.version = l.version;
      return "saved";
    } catch (err) {
      const current = api.conflictOf(err);
      if (!current) throw err;
      this.set({ conflict: current });
      return "conflict";
    }
  }

  /**
   * The room's layouts as the server has them: loads the active layout when it appears or another one becomes
   * active, and adopts someone else's newer version when nothing here is waiting to be saved.
   */
  sync(layouts: readonly Layout[] | undefined): void {
    if (!layouts) return;
    const active = activeLayout(layouts);
    if (!active) {
      if (this.layoutId != null && !this.creating) {
        this.layoutId = null;
        this.version = 0;
        this.undoStack.clear();
        this.saver.reset();
        this.set({ doc: EMPTY_DOC, canUndo: false });
      }
      return;
    }
    const switched = active.id !== this.layoutId;
    const newer = active.version > this.version && !this.saver.hasUnsaved && this.state.status !== "conflict";
    if (!switched && !newer) return;
    this.layoutId = active.id;
    this.version = active.version;
    if (switched) {
      this.undoStack.clear();
      this.saver.reset();
    }
    this.set({ doc: { placements: active.placements, closedDoors: active.closedDoors }, canUndo: this.undoStack.canUndo });
  }

  /** Replaces the doc (one undo step unless `undoable` is false) and schedules the autosave. */
  commit(next: LayoutDoc, undoable = true): void {
    if (undoable) this.undoStack.push(this.state.doc);
    this.set({ doc: next, canUndo: this.undoStack.canUndo });
    this.saver.change(next);
  }

  undo(): void {
    const prev = this.undoStack.pop();
    if (!prev) return;
    this.set({ doc: prev, canUndo: this.undoStack.canUndo });
    this.saver.change(prev);
  }

  /** Conflict: take the server's layout. */
  reloadTheirs(): void {
    const c = this.state.conflict;
    if (!c) return;
    this.version = c.version;
    this.set({ doc: { placements: c.placements, closedDoors: c.closedDoors }, conflict: null });
    this.saver.resume(false);
  }

  /** Conflict: save this doc over the server's version. */
  keepMine(): void {
    const c = this.state.conflict;
    if (!c) return;
    this.version = c.version;
    this.set({ conflict: null });
    this.saver.change(this.state.doc);
    this.saver.resume(true);
  }

  flush(): Promise<void> {
    return this.saver.flush();
  }

  hold(held: boolean): void {
    this.saver.hold(held);
  }

  dispose(): void {
    this.saver.dispose();
    this.listeners.clear();
  }
}
