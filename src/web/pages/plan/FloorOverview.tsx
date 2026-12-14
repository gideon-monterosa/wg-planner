import { useState, type CSSProperties } from "react";
import { Link } from "wouter";
import { usePeople, useRooms } from "../../api.ts";
import type { PlanRoom } from "../../../shared/plan.ts";
import { useFloors } from "../../planner/api.ts";
import { roomArea } from "../../planner/geometry.ts";
import { formatArea } from "../../format.ts";
import FloorPlanSvg, { type RoomLabel } from "./FloorPlanSvg.tsx";

const CARD = "rounded-lg border border-[var(--line)] bg-[var(--surface)]";

function FurnitureLink() {
  return (
    <Link href="/plan/furniture" className="inline-flex min-h-11 items-center px-2 text-sm text-[var(--accent)] hover:underline">
      My furniture <span aria-hidden="true" className="ml-1">→</span>
    </Link>
  );
}

/** `/plan`: the floor seen from above, its rooms, and the app rooms that aren't on a plan yet. */
export default function FloorOverview() {
  const floors = useFloors();
  const rooms = useRooms();
  const people = usePeople();
  const [picked, setPicked] = useState<number | null>(null);

  if (floors.isPending || rooms.isPending) return <p className="text-[var(--muted)]">Loading…</p>;
  if (floors.isError || rooms.isError) return <p role="alert">Could not load the floor plan.</p>;

  const list = [...floors.data].sort((a, b) => a.sort - b.sort || a.id - b.id);
  const floor = list.find((f) => f.id === picked) ?? list[0];
  const roomById = new Map(rooms.data.map((r) => [r.id, r]));
  const personName = (id: number | null) => (id == null ? "Shared" : (people.data?.find((p) => p.id === id)?.name ?? "…"));
  const labels = (r: PlanRoom): RoomLabel => {
    const room = r.roomId == null ? undefined : roomById.get(r.roomId);
    return room ? { name: room.name, owner: personName(room.personId) } : { name: r.label ?? r.key, owner: null };
  };
  const offPlan = rooms.data.filter((r) => r.floorId == null).sort((a, b) => a.sort - b.sort || a.id - b.id);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 md:-mt-2">
        <h1 className="text-xl font-semibold">Plan</h1>
        <div className="ml-auto"><FurnitureLink /></div>
      </div>

      {!floor ? (
        <div className={`${CARD} p-4 text-[var(--muted)]`}>
          <p className="mb-2 font-medium text-[var(--fg)]">No floor plans yet.</p>
          <p className="text-sm">Floor plans are added from the computer. Once there is one, its rooms show up here and you can furnish them.</p>
        </div>
      ) : (
        <>
          {list.length > 1 && (
            <div role="tablist" aria-label="Floors" className="flex gap-1 border-b border-[var(--line)]">
              {list.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  role="tab"
                  aria-selected={f.id === floor.id}
                  onClick={() => setPicked(f.id)}
                  className={`min-h-11 border-b-2 px-3 text-sm ${
                    f.id === floor.id ? "border-[var(--accent)] font-semibold text-[var(--accent)]" : "border-transparent text-[var(--muted)]"
                  }`}
                >
                  {f.name}
                </button>
              ))}
            </div>
          )}
          {/* From 768px the room list sits beside the plan, so both are on screen at once. */}
          <div className="space-y-4 md:grid md:grid-cols-[minmax(0,1fr)_15rem] md:items-start md:gap-4 md:space-y-0 lg:grid-cols-[minmax(0,1fr)_18rem]">
            <section
              aria-label={floor.name}
              className={`${CARD} p-2 md:p-3`}
              style={{ "--plan-chrome": list.length > 1 ? "16rem" : "12.5rem" } as CSSProperties}
            >
              <div className="mb-2 flex items-baseline justify-between gap-2 px-1">
                {list.length === 1 && <h2 className="min-w-0 text-sm font-semibold break-words">{floor.name}</h2>}
                <p className="shrink-0 text-xs text-[var(--muted)]">Tap a room to furnish it</p>
              </div>
              <FloorPlanSvg plan={floor.plan} labels={labels} />
            </section>

            <section aria-labelledby="plan-rooms">
              <h2 id="plan-rooms" className="mb-2 text-base font-semibold">Rooms on {floor.name}</h2>
              <ul className={`${CARD} divide-y divide-[var(--line)]`}>
                {floor.plan.rooms.map((r) => {
                  const { name, owner } = labels(r);
                  const body = (
                    <>
                      <span className="min-w-0 flex-1 font-medium break-words">{name}</span>
                      {owner && <span className="text-sm text-[var(--muted)]">{owner}</span>}
                      <span className="w-16 shrink-0 text-right whitespace-nowrap text-sm tabular-nums text-[var(--muted)]">
                        {formatArea(roomArea(floor.plan, r.key))}
                      </span>
                    </>
                  );
                  return (
                    <li key={r.key}>
                      {r.roomId == null ? (
                        <div className="flex min-h-12 items-center gap-2 px-3 py-1.5 text-[var(--muted)]">{body}</div>
                      ) : (
                        <Link href={`/plan/room/${r.roomId}`} className="flex min-h-12 items-center gap-2 px-3 py-1.5 hover:bg-[var(--line)]/40">
                          {body}
                          <span aria-hidden="true" className="text-[var(--muted)]">›</span>
                        </Link>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          </div>
        </>
      )}

      {offPlan.length > 0 && (
        <section aria-labelledby="off-plan">
          <h2 id="off-plan" className="mb-1 text-base font-semibold">Rooms not on the plan</h2>
          {floor && (
            <p className="mb-2 text-sm text-[var(--muted)]">
              To put one on the plan, open a room and pick it under Room → “Show another room here”.
            </p>
          )}
          <ul className={`${CARD} divide-y divide-[var(--line)]`}>
            {offPlan.map((r) => (
              <li key={r.id} className="flex min-h-12 items-center gap-2 px-3 py-1.5">
                <span className="min-w-0 flex-1 break-words">{r.name}</span>
                <span className="text-sm text-[var(--muted)]">{personName(r.personId)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
