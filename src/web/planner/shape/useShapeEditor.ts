/**
 * State of the shape editor (Room → Edit shape): a draft of the whole floor plan with its own undo, the selection,
 * and saving with conflict handling. The planner shows `draft ?? floor.plan`, so furniture warnings follow the
 * draft live.
 */
import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState } from "react";
import { ApiError } from "../../api.ts";
import type { Floor, FloorPlan } from "../../../shared/plan.ts";
import { conflictCurrent, useSaveFloorPlan } from "../api.ts";
import { boundsOf } from "../geometry/rect.ts";
import { isDirty, reapplyRoomChanges, validateDraft } from "./draft.ts";

export type ShapeSel =
  | { t: "rect"; i: number }
  | { t: "wall"; id: string }
  | { t: "opening"; wallId: string; id: string }
  | { t: "fixture"; id: string }
  | null;

export interface ShapeSession {
  floorId: number;
  /** The plan the draft started from (the server's version `version`). */
  base: FloorPlan;
  version: number;
  draft: FloorPlan;
  undo: FloorPlan[];
  sel: ShapeSel;
  /** The room's north-west corner when editing started: typed numbers are relative to it. */
  origin: [number, number];
  errors: string[];
  /** The server's floor after a 409. */
  conflict: Floor | null;
  notice: string | null;
  saving: boolean;
}

const UNDO_LIMIT = 80;

export function useShapeEditor(floor: Floor, roomKey: string) {
  const [s, setS] = useState<ShapeSession | null>(null);
  const latest = useRef(s);
  useLayoutEffect(() => {
    latest.current = s;
  });
  const save = useSaveFloorPlan();

  const start = useCallback(() => {
    const r = floor.plan.rooms.find((x) => x.key === roomKey);
    if (!r) return;
    const b = boundsOf(r.rects);
    setS({ floorId: floor.id, base: floor.plan, version: floor.version, draft: floor.plan, undo: [], sel: null, origin: [b[0], b[1]], errors: [], conflict: null, notice: null, saving: false });
  }, [floor, roomKey]);

  const cancel = useCallback(() => setS(null), []);

  /** A new draft. `push`: remember the previous one for undo (false while a drag continues). */
  const change = useCallback((draft: FloorPlan, push = true) => {
    setS((o) => {
      if (!o || draft === o.draft) return o;
      const undo = push ? [...o.undo, o.draft].slice(-UNDO_LIMIT) : o.undo;
      return { ...o, draft, undo, errors: [] };
    });
  }, []);

  /** Remembers the current draft for undo (a drag starts). */
  const checkpoint = useCallback(() => {
    setS((o) => (o ? { ...o, undo: [...o.undo, o.draft].slice(-UNDO_LIMIT) } : o));
  }, []);

  const undo = useCallback(() => {
    setS((o) => {
      if (!o || !o.undo.length) return o;
      const undo = o.undo.slice(0, -1);
      return { ...o, draft: o.undo[o.undo.length - 1]!, undo, errors: [] };
    });
  }, []);

  const select = useCallback((sel: ShapeSel) => setS((o) => (o ? { ...o, sel } : o)), []);

  const submit = useCallback(async () => {
    const o = latest.current;
    if (!o) return;
    const v = validateDraft(o.draft, o.base);
    if (!v.ok) {
      setS((x) => (x ? { ...x, errors: v.errors, notice: null } : x));
      return;
    }
    setS((x) => (x ? { ...x, saving: true, errors: [], notice: null } : x));
    try {
      await save.mutateAsync({ id: o.floorId, plan: v.plan, version: o.version });
      setS(null);
    } catch (err) {
      const current = conflictCurrent<Floor>(err);
      const msg = err instanceof ApiError ? err.message : "Check your connection and try again.";
      setS((x) => (x ? { ...x, saving: false, conflict: current ?? null, errors: current ? [] : [`The shape couldn't be saved. ${msg}`] } : x));
    }
  }, [save]);

  /** After a conflict: drop my draft and show what the server has. */
  const reload = useCallback(() => setS(null), []);

  /** After a conflict: my room's changes on top of the server's version; the user checks and saves again. */
  const reapply = useCallback(() => {
    setS((o) => {
      if (!o?.conflict) return o;
      const r = reapplyRoomChanges(o.base, o.draft, o.conflict.plan, roomKey);
      const notice =
        "Your changes are now on top of the latest version. Check the plan and save again." +
        (r.overwritten.length ? ` Both of you changed: ${r.overwritten.join(", ")} (yours is kept).` : "");
      return { ...o, base: o.conflict.plan, version: o.conflict.version, draft: r.plan, undo: [], conflict: null, notice, errors: [] };
    });
  }, [roomKey]);

  return {
    session: s,
    editing: s != null,
    dirty: s ? isDirty(s.base, s.draft) : false,
    start,
    cancel,
    change,
    checkpoint,
    undo,
    select,
    submit,
    reload,
    reapply,
  };
}

export type ShapeEditor = ReturnType<typeof useShapeEditor>;

/** Lets the Room tab's "Edit shape" button (passed in as a slot) start the editor of the planner it sits in. */
export const ShapeEditContext = createContext<{ start: () => void; editing: boolean } | null>(null);
export const useShapeEditContext = () => useContext(ShapeEditContext);
