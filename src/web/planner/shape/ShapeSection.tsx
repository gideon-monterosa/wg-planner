/**
 * The Room tab's "Shape" section: the "Edit shape" button (starts the editor of the planner it sits in, through
 * ShapeEditContext) and the floor's version history with restore.
 */
import { useState } from "react";
import { usePeople } from "../../api.ts";
import { useFloorHistory, useFloors, useRestoreFloor } from "../api.ts";
import { Btn, Note } from "../ui/fields.tsx";
import { useShapeEditContext } from "./useShapeEditor.ts";

const when = (iso: string) => {
  // D1 stores "YYYY-MM-DD HH:MM:SS" in UTC.
  const d = new Date(iso.includes("T") ? iso : `${iso.replace(" ", "T")}Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
};

export default function ShapeSection({ floorId }: { floorId: number }) {
  const ctx = useShapeEditContext();
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2">
      <Note>Change walls, doors, windows, the ceiling and fixed parts like posts and radiators.</Note>
      <div className="flex flex-wrap gap-1.5">
        <Btn variant="primary" onClick={() => ctx?.start()} disabled={!ctx || ctx.editing}>
          Edit shape
        </Btn>
        <Btn onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {open ? "Hide history" : "History"}
        </Btn>
      </div>
      {open && <History floorId={floorId} />}
    </div>
  );
}

function History({ floorId }: { floorId: number }) {
  const history = useFloorHistory(floorId);
  const floors = useFloors();
  const people = usePeople();
  const restore = useRestoreFloor();
  const current = floors.data?.find((f) => f.id === floorId)?.version;
  const name = (id: number | null) => (id == null ? "outside the app" : (people.data?.find((p) => p.id === id)?.name ?? `person ${id}`));

  if (history.isPending) return <Note>Loading the history…</Note>;
  if (history.isError) return <p role="alert" className="text-sm text-[var(--danger)]">The history couldn't be loaded.</p>;
  if (!history.data.length) return <Note>No versions yet.</Note>;
  return (
    <div>
      <ul className="divide-y divide-[var(--line)] text-sm" aria-label="Floor plan versions">
        {history.data.map((h) => (
          <li key={h.version} className="flex min-h-11 items-center gap-2 py-1">
            <span className="min-w-0 flex-1 break-words">
              <b className="tabular-nums">v{h.version}</b> · {when(h.createdAt)} · {name(h.updatedBy)}
            </span>
            {h.version === current ? (
              <span className="text-xs text-[var(--muted)]">current</span>
            ) : (
              <Btn
                disabled={restore.isPending}
                onClick={() => {
                  if (window.confirm(`Restore version ${h.version} (${when(h.createdAt)})? It is saved as a new version; the current plan stays in the history.`))
                    restore.mutate({ id: floorId, version: h.version });
                }}
              >
                Restore
              </Btn>
            )}
          </li>
        ))}
      </ul>
      {restore.isError && <p role="alert" className="text-sm text-[var(--danger)]">Couldn't restore. Please try again.</p>}
      {restore.isSuccess && <p role="status" className="text-sm text-[var(--muted)]">Restored as version {restore.data.version}.</p>}
    </div>
  );
}
