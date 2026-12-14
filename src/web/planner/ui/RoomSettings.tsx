import { useId, useState } from "react";
import { useLocation } from "wouter";
import { ApiError, usePeople, useRoomMutations, useRooms } from "../../api.ts";
import type { Floor } from "../../../shared/plan.ts";
import { conflictCurrent, useFloors, useSaveFloorPlan } from "../api.ts";
import { relinkPlan } from "./relink.ts";

const FIELD = "min-h-11 w-full min-w-0 rounded-lg border border-[var(--field-border)] bg-transparent px-2.5 py-1.5 text-base";
const LABEL = "mb-1 block text-sm text-[var(--muted)]";

/**
 * Room settings for the planner's Room tab: rename the app room, set its owner, or show a different app room in
 * this place on the plan (e.g. "Kind 2" becomes "Manu's Zimmer"). Names and owners write to the rooms table, so
 * the moving list follows.
 */
export default function RoomSettings({ roomId, floorId }: { roomId: number; floorId?: number }) {
  const rooms = useRooms();
  const people = usePeople();
  const floors = useFloors();
  const { patch } = useRoomMutations();
  const save = useSaveFloorPlan();
  const [, navigate] = useLocation();
  const ids = { name: useId(), owner: useId(), link: useId() };

  const room = rooms.data?.find((r) => r.id === roomId);
  const [name, setName] = useState(room?.name ?? "");
  const [prev, setPrev] = useState(room?.name);
  if (room && room.name !== prev) {
    setPrev(room.name);
    setName(room.name);
  }
  const [linkError, setLinkError] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);

  if (rooms.isPending) return <p className="text-sm text-[var(--muted)]">Loading…</p>;
  if (!room) return <p role="alert" className="text-sm">This room no longer exists.</p>;

  const commitName = () => {
    const trimmed = name.trim();
    if (!trimmed) return setName(room.name);
    if (trimmed !== room.name) patch.mutate({ id: room.id, name: trimmed }, { onError: () => setName(room.name) });
  };

  const free = (rooms.data ?? []).filter((r) => r.floorId == null && r.id !== roomId).sort((a, b) => a.sort - b.sort || a.id - b.id);
  const findFloor = (list: Floor[] | undefined) =>
    list?.find((f) => f.id === floorId && f.plan.rooms.some((r) => r.roomId === roomId)) ??
    list?.find((f) => f.plan.rooms.some((r) => r.roomId === roomId));

  const relink = async (to: number) => {
    const target = rooms.data?.find((r) => r.id === to);
    const floor = findFloor(floors.data);
    if (!target || !floor) return setLinkError("Could not find this room on the floor plan.");
    if (!window.confirm(`Show ${target.name} here instead of ${room.name}? ${room.name} leaves the plan; its layouts stay with it.`)) return;
    setLinkError(null);
    setLinking(true);
    try {
      try {
        await save.mutateAsync({ id: floor.id, plan: relinkPlan(floor.plan, roomId, to), version: floor.version });
      } catch (err) {
        // Someone saved the floor meanwhile: retry once on top of their version.
        if (!(err instanceof ApiError) || err.status !== 409) throw err;
        const current = conflictCurrent<Floor>(err) ?? findFloor((await floors.refetch()).data);
        if (!current?.plan.rooms.some((r) => r.roomId === roomId)) throw err;
        await save.mutateAsync({ id: current.id, plan: relinkPlan(current.plan, roomId, to), version: current.version });
      }
      navigate(`/plan/room/${to}`, { replace: true });
    } catch {
      setLinkError("Could not change the room. Please try again.");
    } finally {
      setLinking(false);
    }
  };

  return (
    <div className="space-y-3" aria-label="Room settings" role="group">
      <div>
        <label htmlFor={ids.name} className={LABEL}>Name</label>
        <input
          id={ids.name}
          className={FIELD}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
      </div>
      <div>
        <label htmlFor={ids.owner} className={LABEL}>Owner</label>
        <select
          id={ids.owner}
          className={FIELD}
          value={room.personId ?? ""}
          onChange={(e) => patch.mutate({ id: room.id, personId: e.target.value === "" ? null : Number(e.target.value) })}
        >
          <option value="">Shared</option>
          {people.data?.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      </div>
      {patch.isError && <p role="alert" className="text-sm text-[var(--danger)]">Could not save the room. Please try again.</p>}
      {free.length > 0 && (
        <div>
          <label htmlFor={ids.link} className={LABEL}>Show another room here</label>
          <select
            id={ids.link}
            className={FIELD}
            value=""
            disabled={linking || !floors.data}
            onChange={(e) => e.target.value && relink(Number(e.target.value))}
          >
            <option value="">{linking ? "Saving…" : "Choose a room not on the plan…"}</option>
            {free.map((r) => (
              <option key={r.id} value={r.id}>{r.name}</option>
            ))}
          </select>
        </div>
      )}
      {linkError && <p role="alert" className="text-sm text-[var(--danger)]">{linkError}</p>}
    </div>
  );
}
