/** The Furnish tab: doors, the selected piece, My furniture, the generic catalog, the pieces in the room, My layouts. */
import { useState, type ReactNode } from "react";
import type { FurnitureModel, Placement } from "../../../shared/plan.ts";
import { formatChf } from "../../format.ts";
import { CATS, type CatalogItem } from "../catalog.ts";
import { isOnTop, isWallKind, type CheckResult, type RoomContext } from "../geometry.ts";
import { pipeModules } from "../kinds/pipe.ts";
import { Btn, Empty, H2, Note } from "./fields.tsx";
import { cm } from "./units.ts";

const OPEN_KEY = "planner.openCats";
function loadOpen(): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(OPEN_KEY) ?? "null") as unknown;
    if (Array.isArray(v)) return new Set(v.filter((x): x is string => typeof x === "string"));
  } catch {
    /* ignore */
  }
  return new Set(["Lighting"]);
}

export function DoorsSection({ ctx, closedDoors, onToggle }: { ctx: RoomContext; closedDoors: readonly string[]; onToggle: (id: string) => void }) {
  if (!ctx.doors.length) return null;
  return (
    <>
      <H2>Doors</H2>
      <Note>Close the door you won’t use: its swing stops counting and you can put furniture against it.</Note>
      <div className="flex flex-wrap gap-1.5">
        {ctx.doors.map((d) => {
          const closed = closedDoors.includes(d.id);
          return (
            <Btn key={d.id} variant={closed ? "on" : "default"} aria-pressed={closed} onClick={() => onToggle(d.id)}>
              {cap(d.name)}: {closed ? "closed" : "in use"}
            </Btn>
          );
        })}
      </div>
    </>
  );
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export interface LibraryProps {
  models: readonly FurnitureModel[] | undefined;
  onPlace: (m: FurnitureModel) => void;
  onToggleStatus: (m: FurnitureModel) => void;
}

export function LibrarySection({ models, onPlace, onToggleStatus }: LibraryProps) {
  return (
    <>
      <H2>My furniture</H2>
      <Note>Pieces you own or are considering. Select a placed piece and tap “Save to My furniture” to add it here.</Note>
      {!models ? (
        <Note>Loading…</Note>
      ) : models.length === 0 ? (
        <Empty>Nothing saved yet.</Empty>
      ) : (
        <ul>
          {models.map((m) => (
            <li key={m.id} className="grid grid-cols-[14px_minmax(0,1fr)_auto] items-center gap-2 border-b border-[var(--line)] px-1.5 py-2 text-sm">
              <i aria-hidden="true" className="size-3.5 rounded-sm border border-black/20" style={{ background: m.color }} />
              <span className="min-w-0">
                <span className="block break-words">{m.name}</span>
                <small className="text-[var(--muted)] tabular-nums">
                  {cm(m.w)}×{cm(m.d)}×{cm(m.h)} cm
                  {m.kind === "pipe" ? ` · ${pipeModules(m.params).length} modules` : ""}
                  {m.priceCents != null ? ` · ${formatChf(m.priceCents)}` : ""}
                  {/^https:\/\//.test(m.url) && (
                    <>
                      {" · "}
                      <a href={m.url} target="_blank" rel="noopener noreferrer" className="text-[var(--accent)] underline">
                        shop
                      </a>
                    </>
                  )}
                </small>
              </span>
              <span className="flex flex-wrap justify-end gap-1">
                <Btn onClick={() => onToggleStatus(m)} aria-label={`${m.name}: ${m.status === "own" ? "own" : "considering"}. Tap to change.`}>
                  {m.status === "own" ? "Own" : "Considering"}
                </Btn>
                <Btn variant="primary" onClick={() => onPlace(m)} aria-label={`Place ${m.name}`}>
                  Place
                </Btn>
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function CatalogSection({ onAdd }: { onAdd: (item: CatalogItem) => void }) {
  const [open, setOpen] = useState(loadOpen);
  const toggle = (name: string, isOpen: boolean) => {
    const next = new Set(open);
    if (isOpen) next.add(name);
    else next.delete(name);
    setOpen(next);
    try {
      localStorage.setItem(OPEN_KEY, JSON.stringify([...next]));
    } catch {
      /* ignore */
    }
  };
  return (
    <>
      <H2>Generic pieces</H2>
      <Note>
        Pieces marked “on top” land on the selected piece (a table, nightstand, wall shelf…) or on a free surface; drag them onto anything, including counters and
        built-in shelves. Wall pieces snap to the nearest wall.
      </Note>
      {CATS.map((c) => (
        <details key={c.name} open={open.has(c.name)} onToggle={(e) => toggle(c.name, (e.target as HTMLDetailsElement).open)} className="my-1.5 rounded-xl border border-[var(--line)] px-2.5">
          <summary className="flex min-h-11 cursor-pointer items-center gap-1 text-[14.5px] font-semibold">
            {c.name} <small className="font-normal text-[var(--muted)]">{c.items.length}</small>
          </summary>
          <div className="mb-2.5 grid grid-cols-3 gap-1.5">
            {c.items.map((it, i) => (
              <button
                key={i}
                type="button"
                onClick={() => onAdd(it)}
                className="min-h-11 cursor-pointer rounded-lg border border-[var(--line)] px-2 py-1.5 text-left text-[13px] leading-tight hover:bg-[var(--line)]/50"
              >
                {it.name}
                <span className="block text-[11.5px] text-[var(--muted)]">
                  {isWallKind(it) ? "wall · " : isOnTop(it) ? "on top · " : ""}
                  {cm(it.w)}×{cm(it.d)}
                  {it.h > 0.02 ? `×${cm(it.h)}` : ""}
                </span>
              </button>
            ))}
          </div>
        </details>
      ))}
    </>
  );
}

export function InRoomSection({ placements, checks, selected, onSelect }: { placements: readonly Placement[]; checks: ReadonlyMap<string, CheckResult>; selected: string | null; onSelect: (id: string) => void }) {
  if (!placements.length) return null;
  return (
    <>
      <H2>In the room</H2>
      <ul>
        {placements.map((p) => {
          const r = checks.get(p.id);
          const on = p.id === selected;
          return (
            <li key={p.id}>
              <button
                type="button"
                aria-current={on || undefined}
                onClick={() => onSelect(p.id)}
                className={`grid min-h-11 w-full cursor-pointer grid-cols-[14px_minmax(0,1fr)_auto] items-center gap-2 rounded-md border-b border-[var(--line)] px-1.5 py-2 text-left text-sm ${
                  on ? "bg-[#fff8b8] dark:bg-[#4a4515]" : ""
                }`}
              >
                <i aria-hidden="true" className="size-3.5 rounded-sm border border-black/20" style={{ background: p.color }} />
                <span className="truncate">{p.name}</span>
                <small className={`whitespace-nowrap tabular-nums ${r?.bad ? "text-[var(--danger)]" : "text-[var(--muted)]"}`}>
                  {cm(p.w)}×{cm(p.d)}×{cm(p.h)}
                  {r?.bad ? " · !" : r?.mid ? " · door/overlap" : ""}
                </small>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

export function FurnishTab({ children }: { children: ReactNode }) {
  return <div className="pb-7">{children}</div>;
}
