/** The selected piece: sizes, position, turn, kind options, colour, status lines and actions (the artifact's `.ed`). */
import type { FurnitureModel, Placement } from "../../../shared/plan.ts";
import { COLORS } from "../catalog.ts";
import { isOnTop, isRail, isWallKind, placementZ0, railEnds, surfaceAt, type CheckResult, type RoomContext } from "../geometry.ts";
import { PIPE_MODULES, pipeModules, type PipeModule } from "../kinds/pipe.ts";
import { teddyCfg } from "../kinds/teddy.ts";
import { Btn, Check, Field } from "./fields.tsx";
import {
  furnitureColors, pipeAddModule, pipeMirror, pipeModuleWidth, pipeRemoveModule, setClothesLength, setRailHeight, setTeddyCfg,
  type TeddyCfg,
} from "./pieces.ts";
import { railEndText, statusLines } from "./status.ts";
import { cm, cmToM, degToRad, fromRoomCm, radToDeg, toRoomCm } from "./units.ts";

const MOD_NAMES: Record<PipeModule, string> = { hang: "Hanging + drawer", double: "Double hanging", shelf: "Shelves" };
const END_MODES = [["auto", "Auto"], ["wall", "Straight into a wall"], ["side", "Arm back to the wall beside"], ["foot", "Foot down"]] as const;

export interface PieceEditorProps {
  ctx: RoomContext;
  placements: readonly Placement[];
  piece: Placement;
  result: CheckResult;
  models: readonly FurnitureModel[];
  /** Applies a change; `moves` = position or turn changed, so things on top move along. */
  onApply: (next: Placement, moves?: boolean) => void;
  onTurn: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onSaveToLibrary: () => void;
  savingToLibrary?: boolean;
}

export function PieceEditor({ ctx, placements, piece: p, result: r, models, onApply, onTurn, onDuplicate, onDelete, onSaveToLibrary, savingToLibrary }: PieceEditorProps) {
  const [ox, oy] = ctx.bounds;
  const z0 = placementZ0(ctx, placements, p);
  const num = (v: string, fn: (m: number) => void) => {
    const m = cmToM(v);
    if (m != null) fn(m);
  };
  const inLib = p.modelId != null && models.some((m) => m.id === p.modelId);
  const extra = furnitureColors(models);
  const lines = statusLines(ctx, p, r);
  const ends = p.kind === "crail" ? (r.ends ?? railEnds(ctx, placements, p)) : null;

  return (
    <section aria-label={`Selected: ${p.name}`} className="my-2.5 rounded-xl border-2 border-[#ffe600] p-3">
      <div className="flex gap-2">
        <Field type="text" label="Name" value={p.name} maxLength={60} onCommit={(v) => onApply({ ...p, name: v.trim().slice(0, 60) || "Item" })} />
      </div>

      {p.kind === "pipe" && (
        <div className="mt-2">
          <p className="text-[13.5px] font-semibold">Modules, left → right (facing it):</p>
          {pipeModules(p.params).map((m, i) => (
            <div key={i} className="my-1 flex items-center gap-2">
              <span className="flex-1 text-sm">
                {i + 1}. {MOD_NAMES[m]} · {cm(pipeModuleWidth(p))} cm
              </span>
              {pipeModules(p.params).length > 1 && (
                <Btn variant="danger" onClick={() => onApply(pipeRemoveModule(p, i))} aria-label={`Remove module ${i + 1}`}>
                  Remove
                </Btn>
              )}
            </div>
          ))}
          <div className="mt-1 flex flex-wrap gap-1.5">
            {PIPE_MODULES.map((k) => (
              <Btn key={k} onClick={() => onApply(pipeAddModule(p, k))}>
                + {MOD_NAMES[k]}
              </Btn>
            ))}
            <Btn onClick={() => onApply(pipeMirror(p))}>Mirror order</Btn>
          </div>
        </div>
      )}

      <div className="mt-2 flex gap-2">
        <Field
          label={p.kind === "crail" ? "Clothes width cm" : "Width cm"}
          value={cm(p.w)}
          disabled={p.kind === "pipe"}
          title={p.kind === "pipe" ? "Set by the modules" : undefined}
          onCommit={(v) => num(v, (m) => onApply({ ...p, w: Math.max(0.05, m) }))}
        />
        <Field label={p.kind === "crail" ? "Rail length cm" : "Depth cm"} value={cm(p.d)} onCommit={(v) => num(v, (m) => onApply({ ...p, d: Math.max(0.05, m) }))} />
        <Field label="Height cm" value={cm(p.h)} onCommit={(v) => num(v, (m) => onApply({ ...p, h: Math.max(0.005, m) }))} />
      </div>

      {isRail(p) ? (
        <>
          <div className="mt-2 flex gap-2">
            <Field label="Rail height above floor cm" value={cm(z0 + p.h)} onCommit={(v) => num(v, (m) => onApply(setRailHeight(p, m), true))} />
            <Field label="Clothes length cm" value={cm(p.h)} onCommit={(v) => num(v, (m) => onApply(setClothesLength(p, z0, m)))} />
          </div>
          <Check label="Show hanging clothes" checked={p.params.clothes !== false} onChange={(v) => onApply({ ...p, params: { ...p.params, clothes: v } })} />
          {ends && (
            <>
              <div className="flex gap-2">
                {(["mA", "mB"] as const).map((k, i) => (
                  <label key={k} className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-[var(--muted)]">
                    End {i + 1} ({i ? "front" : "back"})
                    <select
                      className="min-h-11 w-full min-w-0 rounded-lg border border-[var(--field-border)] bg-[var(--bg)] px-1 text-base text-[var(--fg)]"
                      value={typeof p.params[k] === "string" ? (p.params[k] as string) : "auto"}
                      onChange={(e) => onApply({ ...p, params: { ...p.params, [k]: e.target.value } })}
                    >
                      {END_MODES.map(([v, t]) => (
                        <option key={v} value={v}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
              <p className="my-1.5 text-[13px] text-[var(--muted)]">
                End 1: <span className={ends[0]!.ok ? "" : "text-[var(--danger)]"}>{railEndText(ends[0]!)}</span>. End 2:{" "}
                <span className={ends[1]!.ok ? "" : "text-[var(--danger)]"}>{railEndText(ends[1]!)}</span>. Auto goes straight into a wall (or a post, counter or shelf) when an end is
                within 8 cm of one; if the rail runs along a wall within 35 cm it bends an arm back into it; otherwise it puts a foot down.
              </p>
            </>
          )}
        </>
      ) : isWallKind(p) ? (
        <div className="mt-2 flex gap-2">
          <Field label="Mounted at (bottom edge above floor) cm" value={cm(z0)} onCommit={(v) => num(v, (m) => onApply({ ...p, z: Math.max(0, m) }))} />
        </div>
      ) : null}

      {isOnTop(p) && (
        <p className="my-1.5 text-[13px] text-[var(--muted)]">
          {(() => {
            const s = surfaceAt(ctx, placements, p);
            return s.name ? (
              <>
                Sits on the <b className="text-[var(--fg)]">{s.name}</b> at {cm(s.z)} cm.
              </>
            ) : (
              "Sits on the floor. Drag it onto a table, nightstand, wall shelf or counter to put it on top."
            );
          })()}
        </p>
      )}

      <div className="mt-2 flex gap-2">
        <Field label="From west edge cm" value={toRoomCm(p.x, ox)} onCommit={(v) => { const x = fromRoomCm(v, ox); if (x != null) onApply({ ...p, x }, true); }} />
        <Field label="From north edge cm" value={toRoomCm(p.y, oy)} onCommit={(v) => { const y = fromRoomCm(v, oy); if (y != null) onApply({ ...p, y }, true); }} />
        <Field label="Turn °" step={5} value={radToDeg(p.rot)} onCommit={(v) => { const d = parseFloat(v); if (Number.isFinite(d)) onApply({ ...p, rot: degToRad(d) }, true); }} />
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Colour">
        {COLORS.map((c) => (
          <Swatch key={c} color={c} label={`Colour ${c}`} on={p.color.toLowerCase() === c} onClick={() => onApply({ ...p, color: c })} />
        ))}
      </div>
      {extra.length > 0 && (
        <>
          <p className="mt-1 text-xs text-[var(--muted)]">Colours from My furniture</p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Colours from My furniture">
            {extra.map((c) => (
              <Swatch key={c.color} color={c.color} label={`Colour of ${c.name}`} on={p.color.toLowerCase() === c.color} onClick={() => onApply({ ...p, color: c.color })} />
            ))}
          </div>
        </>
      )}

      <div className="mt-2" aria-live="polite">
        {lines.map((l, i) => (
          <StatusDot key={i} level={l.level} text={l.text} />
        ))}
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5">
        <Btn onClick={onTurn}>Turn 90°</Btn>
        <Btn onClick={onDuplicate}>Duplicate</Btn>
        <Btn variant="danger" onClick={onDelete}>
          Delete
        </Btn>
        <Btn variant="primary" onClick={onSaveToLibrary} disabled={savingToLibrary}>
          {inLib ? "Update in My furniture" : "Save to My furniture"}
        </Btn>
      </div>

      {p.style === "teddy" && (
        <div className="mt-3">
          <b className="text-sm">Teddy setup</b>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {(
              [
                ["sofa", "Sofa"],
                ["bed", "Double bed"],
                ["pit", "Conversation pit"],
              ] as [TeddyCfg, string][]
            ).map(([k, l]) => (
              <Btn key={k} variant={teddyCfg(p.params) === k ? "on" : "default"} aria-pressed={teddyCfg(p.params) === k} onClick={() => teddyCfg(p.params) !== k && onApply(setTeddyCfg(p, k), true)}>
                {l}
              </Btn>
            ))}
          </div>
          <p className="mt-1 text-[13px] text-[var(--muted)]">Bed and conversation pit pull the top mattress forward, so the footprint grows to 200×200 cm (the back edge stays put).</p>
        </div>
      )}
      <p className="mt-2 text-[13px] text-[var(--muted)]">
        Position = centre of the piece. Arrow keys nudge 1 cm (Shift: 10 cm), R turns it. Lamps, plants and other things standing on it move along.
      </p>
    </section>
  );
}

function Swatch({ color, label, on, onClick }: { color: string; label: string; on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={on}
      title={label}
      onClick={onClick}
      className={`size-11 cursor-pointer rounded-full border-2 ${on ? "border-[var(--fg)]" : "border-[var(--line)]"}`}
      style={{ background: color }}
    />
  );
}

export function StatusDot({ level, text }: { level: "ok" | "mid" | "bad"; text: string }) {
  const dot = level === "bad" ? "bg-[var(--danger)]" : level === "mid" ? "bg-[#ff7a00]" : "bg-[#3a9a4a]";
  const color = level === "bad" ? "text-[var(--danger)]" : level === "mid" ? "text-[#a85a00] dark:text-[#ffa24d]" : "";
  return (
    <div className={`relative my-1 pl-4 text-[13px] ${color}`}>
      <span aria-hidden="true" className={`absolute top-[5px] left-0 size-[9px] rounded-full ${dot}`} />
      {level !== "ok" && <span className="sr-only">{level === "bad" ? "Problem: " : "Check: "}</span>}
      {text}
    </div>
  );
}
