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
  /** `keepalive`: the page is being hidden or left, the request must outlive it. */
  save: (input: { id: number; placements: Placement[]; closedDoors: string[]; version: number; keepalive?: boolean }) => Promise<Layout>;
  /** `ifNoneActive`: fail with a 409 carrying the active layout if the room already has one. */
  create: (input: { roomId: number; name: string; placements: Placement[]; closedDoors: string[]; ifNoneActive?: boolean }) => Promise<Layout>;
  /** The server's current layout if `err` is a 409 conflict (or the active layout for `ifNoneActive`). */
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
  /** Bumped whenever the session leaves a layout; saves started before no longer apply their result. */
  private generation = 0;
  /** The latest version each layout was saved at, by any save (also ones that finished after leaving it). */
  private readonly known = new Map<number, number>();
  /** Set while flushing for a page that is being hidden or left. */
  private keepalive = false;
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

  /**
   * Saves the doc to the layout being edited. Each save is tagged with the generation it started in: once sync()
   * moved to another layout, its result (or error) no longer touches the layout id, version or conflict.
   */
  private async save(value: LayoutDoc): Promise<"saved" | "conflict"> {
    const api = this.api;
    if (!api) throw new Error("No API");
    const gen = this.generation;
    const stale = () => gen !== this.generation;
    if (this.layoutId == null) {
      // First change in a room without layouts: create "My layout". The server makes it active, or answers 409
      // with the active layout if someone else created one meanwhile: that one is then edited, as a conflict.
      const creating = (this.creating ??= api.create({ roomId: this.roomId, name: "My layout", ...value, ifNoneActive: true }));
      try {
        const l = await creating;
        if (stale()) return "saved";
        this.layoutId = l.id;
        this.version = l.version;
        return "saved";
      } catch (err) {
        if (stale()) return "saved";
        const current = api.conflictOf(err);
        if (!current) throw err;
        this.layoutId = current.id;
        this.version = current.version;
        this.set({ conflict: current });
        return "conflict";
      } finally {
        if (this.creating === creating) this.creating = null;
      }
    }
    const id = this.layoutId;
    try {
      const l = await api.save({ id, ...value, version: this.version, ...(this.keepalive ? { keepalive: true } : {}) });
      this.known.set(id, l.version);
      if (stale()) return "saved";
      this.version = l.version;
      return "saved";
    } catch (err) {
      if (stale()) return "saved";
      const current = api.conflictOf(err);
      if (!current) throw err;
      this.set({ conflict: current });
      return "conflict";
    }
  }

  /**
   * Leaves the layout being edited (another one became active, or none is left): later results of its saves are
   * ignored, and a change still waiting to be saved is saved to that layout after its in-flight save, best effort.
   */
  private leave(): void {
    this.generation++;
    const oldId = this.layoutId;
    const oldVersion = this.version;
    const inConflict = this.state.conflict != null;
    const { pending, settled } = this.saver.reset();
    if (inConflict) this.set({ conflict: null });
    const api = this.api;
    if (!pending || oldId == null || !api || inConflict) return;
    void settled
      .then(() => api.save({ id: oldId, ...pending, version: this.known.get(oldId) ?? oldVersion }))
      .then((l) => this.known.set(oldId, l.version))
      .catch(() => {});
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
        this.leave();
        this.layoutId = null;
        this.version = 0;
        this.undoStack.clear();
        this.set({ doc: EMPTY_DOC, canUndo: false });
      }
      return;
    }
    const switched = active.id !== this.layoutId;
    const newer = active.version > this.version && !this.saver.hasUnsaved && this.state.status !== "conflict";
    if (!switched && !newer) return;
    // While "My layout" is being created, the active layout showing up is that one (or someone else's, which the
    // create then answers with a 409): keep the changes made meanwhile, the create's outcome settles it.
    const creatingFirst = this.layoutId == null && this.creating != null;
    if (switched && !creatingFirst) {
      this.leave();
      this.undoStack.clear();
    }
    this.layoutId = active.id;
    this.version = active.version;
    if (creatingFirst && this.saver.hasUnsaved) return;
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

  /**
   * Saves a pending change now. `keepalive` (page hidden or left): the save request starts synchronously and
   * is sent with fetch keepalive so it survives the page.
   */
  flush(opts: { keepalive?: boolean } = {}): Promise<void> {
    this.keepalive = opts.keepalive ?? false;
    try {
      return this.saver.flush();
    } finally {
      this.keepalive = false;
    }
  }

  /**
   * The editor unmounts: saves what is still pending (also mid-drag). The save may finish after unmount; React
   * has unsubscribed by then, so it only updates this session and the query cache.
   */
  close(): Promise<void> {
    return this.saver.close();
  }

  /** The editor (re)mounts, e.g. after StrictMode's trial unmount: autosave goes back to its delay. */
  open(): void {
    this.saver.reopen();
  }

  hold(held: boolean): void {
    this.saver.hold(held);
  }

  dispose(): void {
    this.saver.dispose();
    this.listeners.clear();
  }
}
