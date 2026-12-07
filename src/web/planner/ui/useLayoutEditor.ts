/** React binding of a LayoutSession: the room's layouts from the API plus the working copy of the active one. */
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import type { Layout } from "../../../shared/plan.ts";
import { conflictCurrent, useCreateLayout, useRoomLayouts, useSaveLayout } from "../api.ts";
import { activeLayout, LayoutSession, type LayoutDoc, type SessionState } from "./layoutSession.ts";

export type { LayoutDoc } from "./layoutSession.ts";

export interface LayoutEditor extends SessionState {
  /** Server layouts of the room (active first). */
  layouts: Layout[] | undefined;
  loading: boolean;
  active: Layout | undefined;
  commit: (next: LayoutDoc, undoable?: boolean) => void;
  undo: () => void;
  reloadTheirs: () => void;
  keepMine: () => void;
  /** Saves pending changes now (before switching layouts). */
  flush: () => Promise<void>;
  /** Holds the autosave while a drag is in progress. */
  hold: (held: boolean) => void;
}

/** Mount once per room (key the component by room). */
export function useLayoutEditor(roomId: number): LayoutEditor {
  const q = useRoomLayouts(roomId);
  const save = useSaveLayout();
  const create = useCreateLayout();
  const [session] = useState(() => new LayoutSession(roomId));
  useLayoutEffect(() => {
    session.setApi({ save: save.mutateAsync, create: create.mutateAsync, conflictOf: (e) => conflictCurrent<Layout>(e) });
  });
  useEffect(() => session.sync(q.data), [session, q.data]);
  useEffect(() => () => session.dispose(), [session]);
  const state = useSyncExternalStore(session.subscribe, session.getState);
  return {
    ...state,
    layouts: q.data,
    loading: q.isPending,
    active: activeLayout(q.data),
    commit: (next, undoable) => session.commit(next, undoable),
    undo: () => session.undo(),
    reloadTheirs: () => session.reloadTheirs(),
    keepMine: () => session.keepMine(),
    flush: () => session.flush(),
    hold: (h) => session.hold(h),
  };
}
