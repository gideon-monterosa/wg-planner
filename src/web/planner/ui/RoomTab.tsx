/** The Room tab: facts, the room settings slot (Task F), the shape editor's entry and history (Task G), show toggles. */
import { useMemo, type ReactNode } from "react";
import type { FloorPlan } from "../../../shared/plan.ts";
import type { ShowOptions } from "../scene/controller.ts";
import { Btn, Check, H2, Note } from "./fields.tsx";
import { roomFacts } from "./roomFacts.ts";

export interface RoomTabProps {
  plan: FloorPlan;
  roomKey: string;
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

export function RoomTab({ plan, roomKey, show, onShow, onClearMeasure, onFit, editShape, roomSettings }: RoomTabProps) {
  const facts = useMemo(() => roomFacts(plan, roomKey), [plan, roomKey]);
  const note = plan.rooms.find((r) => r.key === roomKey)?.note;
  return (
    <div className="pb-7">
      <H2>Room facts</H2>
      <table className="w-full border-collapse text-[13.5px]">
        <tbody>
          {facts.map((f) => (
            <tr key={f.label} className="border-b border-[var(--line)]">
              <td className="py-1.5 pr-2">{f.label}</td>
              <td className="py-1.5 text-right whitespace-nowrap tabular-nums">{f.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {note ? <p className="mt-2.5 border-t border-[var(--line)] pt-2.5 text-[12.5px] text-[var(--muted)]">{note}</p> : null}

      {roomSettings ? (
        <>
          <H2>Room settings</H2>
          {roomSettings}
        </>
      ) : null}

      <H2>Shape</H2>
      {editShape ?? <Note>Walls, doors, windows and fixed parts come from the floor plan. Editing the shape here comes soon.</Note>}

      <H2>Show</H2>
      <Check label="Wall dimensions and headroom lines" checked={show.dims} onChange={(v) => onShow({ dims: v })} />
      <Check label="Ceiling in 3D view" checked={show.ceiling} onChange={(v) => onShow({ ceiling: v })} />
      <Check label="Furniture names in plan" checked={show.names} onChange={(v) => onShow({ names: v })} />
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        <Btn onClick={onClearMeasure}>Clear measurements</Btn>
        {onFit && <Btn onClick={onFit}>Centre the room</Btn>}
      </div>
    </div>
  );
}
