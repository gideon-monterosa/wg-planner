/** The Room tab: doors, show toggles, the shape editor's entry and history (Task G), room settings (Task F), facts. */
import { useMemo, type ReactNode } from "react";
import type { FloorPlan } from "../../../shared/plan.ts";
import { netFloorArea, type RoomContext } from "../geometry.ts";
import type { ShowOptions } from "../scene/controller.ts";
import { Btn, Check, H2, Note, Segmented } from "./fields.tsx";
import { roomFacts } from "./roomFacts.ts";
import { m2 } from "./units.ts";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function DoorsSection({ ctx, closedDoors, onToggle }: { ctx: RoomContext; closedDoors: readonly string[]; onToggle: (id: string) => void }) {
  if (!ctx.doors.length) return null;
  return (
    <>
      <H2>Doors</H2>
      <Note>Furniture can stand in front of a closed door.</Note>
      <ul className="divide-y divide-[var(--line)]">
        {ctx.doors.map((d) => {
          const value = closedDoors.includes(d.id) ? "closed" : "open";
          return (
            <li key={d.id} className="flex items-center gap-3 py-1.5 text-sm">
              <span className="min-w-0 flex-1 break-words">{cap(d.name)}</span>
              <Segmented
                label={cap(d.name)}
                options={[
                  ["open", "In use"],
                  ["closed", "Closed"],
                ]}
                value={value}
                onChange={(v) => v !== value && onToggle(d.id)}
                className="shrink-0"
              />
            </li>
          );
        })}
      </ul>
    </>
  );
}

export interface RoomTabProps {
  plan: FloorPlan;
  roomKey: string;
  ctx: RoomContext;
  closedDoors: readonly string[];
  onToggleDoor: (id: string) => void;
  show: ShowOptions;
  onShow: (s: Partial<ShowOptions>) => void;
  onClearMeasure: () => void;
  /** Resets the camera to the whole room. */
  onFit?: () => void;
  /** Task G: the "Edit shape" entry (a button or link). */
  editShape?: ReactNode;
  /** Task F: rename, owner, link to the app room. */
  roomSettings?: ReactNode;
}

export function RoomTab({ plan, roomKey, ctx, closedDoors, onToggleDoor, show, onShow, onClearMeasure, onFit, editShape, roomSettings }: RoomTabProps) {
  const facts = useMemo(() => roomFacts(plan, roomKey), [plan, roomKey]);
  const area = useMemo(() => netFloorArea(plan, roomKey), [plan, roomKey]);
  const note = plan.rooms.find((r) => r.key === roomKey)?.note;
  return (
    <div className="pb-7">
      <p className="text-sm text-[var(--muted)]">
        <b className="font-semibold text-[var(--fg)] tabular-nums">{m2(area)}</b> of free floor area
      </p>
      <DoorsSection ctx={ctx} closedDoors={closedDoors} onToggle={onToggleDoor} />

      <H2>Show</H2>
      <Check label="Wall dimensions and headroom lines" checked={show.dims} onChange={(v) => onShow({ dims: v })} />
      <Check label="Furniture names in plan" checked={show.names} onChange={(v) => onShow({ names: v })} />
      <Check label="Ceiling in 3D view" checked={show.ceiling} onChange={(v) => onShow({ ceiling: v })} />
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {onFit && <Btn onClick={onFit}>Centre the room</Btn>}
        <Btn onClick={onClearMeasure}>Clear measurements</Btn>
      </div>

      <H2>Shape</H2>
      {editShape ?? <Note>Walls, doors, windows and fixed parts come from the floor plan.</Note>}

      {roomSettings ? (
        <>
          <H2>Room settings</H2>
          {roomSettings}
        </>
      ) : null}

      <H2>Room facts</H2>
      <table className="w-full border-collapse text-sm">
        <tbody>
          {facts.map((f) => (
            <tr key={f.label} className="border-b border-[var(--line)]">
              <td className="py-1.5 pr-2">{f.label}</td>
              <td className="py-1.5 text-right whitespace-nowrap tabular-nums">{f.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {note ? <p className="mt-2.5 text-xs text-[var(--muted)]">{note}</p> : null}
    </div>
  );
}
