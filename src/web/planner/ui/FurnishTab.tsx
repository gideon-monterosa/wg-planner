/** The Furnish tab: My furniture, the generic catalog and the pieces in the room. */
import { useState, type ReactNode } from "react";
import { Link } from "wouter";
import type { FurnitureModel, Placement } from "../../../shared/plan.ts";
import { formatChf } from "../../format.ts";
import { CATS, type CatalogItem } from "../catalog.ts";
import { isOnTop, isWallKind, type CheckResult } from "../geometry.ts";
import { pipeModules } from "../kinds/pipe.ts";
import { Btn, Empty, H2, Note } from "./fields.tsx";
import { Dot } from "./PieceBar.tsx";
import { shortStatus } from "./status.ts";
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

export interface LibraryProps {
  models: readonly FurnitureModel[] | undefined;
  onPlace: (m: FurnitureModel) => void;
}

export function LibrarySection({ models, onPlace }: LibraryProps) {
  return (
    <>
      <div className="mb-1 flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold">My furniture</h2>
        <Link href="/plan/furniture" aria-label="Manage My furniture" className="-mr-2 inline-flex min-h-11 items-center px-2 text-sm text-[var(--accent)] underline">
          Manage
        </Link>
      </div>
      {!models ? (
        <Note>Loading…</Note>
      ) : models.length === 0 ? (
        <Empty>Nothing saved yet. Select a piece in the room and save it from its editor.</Empty>
      ) : (
        <ul className="space-y-2">
          {models.map((m) => (
            <li key={m.id} className="flex items-center gap-3 rounded-lg border border-[var(--line)] bg-[var(--surface)] p-3">
              <Colour color={m.color} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium" title={m.name}>
                  {m.name}
                </p>
                <p className="text-xs text-[var(--muted)] tabular-nums">
                  {cm(m.w)} × {cm(m.d)} × {cm(m.h)} cm
                  {m.kind === "pipe" ? ` · ${pipeModules(m.params).length} modules` : ""}
                </p>
                <p className="text-xs text-[var(--muted)]">
                  {m.status === "own" ? "Own" : "Considering"}
                  {m.priceCents != null ? ` · ${formatChf(m.priceCents)}` : ""}
                  {/^https:\/\//.test(m.url) && (
                    <>
                      {" · "}
                      <a href={m.url} target="_blank" rel="noopener noreferrer" aria-label={`Shop page of ${m.name} (new tab)`} className="-mx-2 -my-3 inline-block px-2 py-3 text-[var(--accent)] underline">
                        Shop
                      </a>
                    </>
                  )}
                </p>
              </div>
              <Btn variant="primary" className="shrink-0" onClick={() => onPlace(m)} aria-label={`Place ${m.name}`}>
                Place
              </Btn>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Colour({ color }: { color: string }) {
  return <i aria-hidden="true" className="size-4 shrink-0 rounded-sm border border-[var(--field-border)]" style={{ background: color }} />;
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
      <Note>“On top” pieces land on the last table or shelf you selected.</Note>
      {CATS.map((c) => (
        <details key={c.name} open={open.has(c.name)} onToggle={(e) => toggle(c.name, (e.target as HTMLDetailsElement).open)} className="my-2 rounded-lg border border-[var(--line)] px-3">
          <summary className="flex min-h-11 cursor-pointer items-center gap-1 text-sm font-medium">
            {c.name} <span className="text-xs font-normal text-[var(--muted)]">{c.items.length}</span>
          </summary>
          <div className="mb-3 grid grid-cols-2 gap-2 min-[1100px]:grid-cols-3 sm:max-md:grid-cols-3">
            {c.items.map((it, i) => (
              <button
                key={i}
                type="button"
                onClick={() => onAdd(it)}
                className="min-h-11 min-w-0 cursor-pointer rounded-lg border border-[var(--line)] px-2.5 py-2 text-left text-sm break-words hover:bg-[var(--line)]/40"
              >
                {it.name}
                <span className="block text-xs text-[var(--muted)] tabular-nums">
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

export function InRoomSection({ placements, checks, onSelect }: { placements: readonly Placement[]; checks: ReadonlyMap<string, CheckResult>; onSelect: (id: string) => void }) {
  if (!placements.length) return null;
  return (
    <>
      <H2>In the room</H2>
      <ul className="divide-y divide-[var(--line)]">
        {placements.map((p) => {
          const r = checks.get(p.id);
          const status = r && shortStatus(r);
          return (
            <li key={p.id}>
              <button type="button" onClick={() => onSelect(p.id)} className="flex min-h-11 w-full cursor-pointer items-center gap-3 py-1.5 text-left hover:bg-[var(--line)]/40">
                <Colour color={p.color} />
                <span className="min-w-0 flex-1 truncate text-sm">{p.name}</span>
                {status && status.level !== "ok" ? (
                  <span className={`flex shrink-0 items-center gap-1.5 text-xs ${status.level === "bad" ? "text-[var(--danger)]" : ""}`}>
                    <Dot level={status.level} />
                    {status.text}
                  </span>
                ) : (
                  <span className="shrink-0 text-xs text-[var(--muted)] tabular-nums">
                    {cm(p.w)} × {cm(p.d)}
                  </span>
                )}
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
