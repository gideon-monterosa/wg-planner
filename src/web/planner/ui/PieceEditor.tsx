/** The selected piece's details below its PieceBar: size, position and turn, then kind options, colour, name and saving. */
import type { FurnitureModel, Placement } from "../../../shared/plan.ts";
import { COLORS } from "../catalog.ts";
import { isOnTop, isRail, isWallKind, placementZ0, railEnds, surfaceAt, type CheckResult, type RoomContext } from "../geometry.ts";
import { PIPE_MODULES, pipeModules, type PipeModule } from "../kinds/pipe.ts";
import { teddyCfg } from "../kinds/teddy.ts";
import { Btn, Check, Field, H2, Note, Segmented } from "./fields.tsx";
import { Dot } from "./PieceBar.tsx";
import {
  furnitureColors, pipeAddModule, pipeMirror, pipeModuleWidth, pipeRemoveModule, setClothesLength, setRailHeight, setTeddyCfg,
  type TeddyCfg,
} from "./pieces.ts";
import { railEndText, statusLines, type StatusLine } from "./status.ts";
import { cm, cmToM, degToRad, fromRoomCm, radToDeg, toRoomCm } from "./units.ts";

const MOD_NAMES: Record<PipeModule, string> = { hang: "Hanging + drawer", double: "Double hanging", shelf: "Shelves" };
const END_MODES = [["auto", "Auto"], ["wall", "Wall"], ["side", "Arm"], ["foot", "Foot"]] as const;
type EndMode = (typeof END_MODES)[number][0];
const endMode = (v: unknown): EndMode => END_MODES.find(([m]) => m === v)?.[0] ?? "auto";
const TEDDY: readonly (readonly [TeddyCfg, string])[] = [["sofa", "Sofa"], ["bed", "Double bed"], ["pit", "Pit"]];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export interface PieceEditorProps {
  ctx: RoomContext;
  placements: readonly Placement[];
  piece: Placement;
  result: CheckResult;
  models: readonly FurnitureModel[];
  /** Applies a change; `moves` = position or turn changed, so things on top move along. */
  onApply: (next: Placement, moves?: boolean) => void;
  onSaveToLibrary: () => void;
  savingToLibrary?: boolean;
}

export function PieceEditor({ ctx, placements, piece: p, result: r, models, onApply, onSaveToLibrary, savingToLibrary }: PieceEditorProps) {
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
    <div className="pb-7">
      <div className="flex items-end gap-2">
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

      <div className="mt-2 flex items-end gap-2">
        <Field label="From west cm" value={toRoomCm(p.x, ox)} onCommit={(v) => { const x = fromRoomCm(v, ox); if (x != null) onApply({ ...p, x }, true); }} />
        <Field label="From north cm" value={toRoomCm(p.y, oy)} onCommit={(v) => { const y = fromRoomCm(v, oy); if (y != null) onApply({ ...p, y }, true); }} />
        <Field label="Turn °" step={5} value={radToDeg(p.rot)} onCommit={(v) => { const d = parseFloat(v); if (Number.isFinite(d)) onApply({ ...p, rot: degToRad(d) }, true); }} />
      </div>

      {isRail(p) ? (
        <>
          <div className="mt-2 flex items-end gap-2">
            <Field label="Height above floor cm" value={cm(z0 + p.h)} onCommit={(v) => num(v, (m) => onApply(setRailHeight(p, m), true))} />
            <Field label="Clothes length cm" value={cm(p.h)} onCommit={(v) => num(v, (m) => onApply(setClothesLength(p, z0, m)))} />
          </div>
          <Check label="Show hanging clothes" checked={p.params.clothes !== false} onChange={(v) => onApply({ ...p, params: { ...p.params, clothes: v } })} />
          {ends && (
            <>
              {(["mA", "mB"] as const).map((k, i) => {
                const name = i ? "Front end" : "Back end";
                const end = ends[i]!;
                return (
                  <div key={k} className="mt-2">
                    <p className="mb-1 text-xs text-[var(--muted)]">{name}</p>
                    <Segmented
                      label={name}
                      options={END_MODES}
                      value={endMode(p.params[k])}
                      onChange={(v) => onApply({ ...p, params: { ...p.params, [k]: v } })}
                      className="flex w-full"
                    />
                    <p className={`mt-1 text-xs ${end.ok ? "text-[var(--muted)]" : "text-[var(--danger)]"}`}>{cap(railEndText(end))}</p>
                  </div>
                );
              })}
            </>
          )}
        </>
      ) : isWallKind(p) ? (
        <div className="mt-2 flex items-end gap-2">
          <Field label="Bottom edge above floor cm" value={cm(z0)} onCommit={(v) => num(v, (m) => onApply({ ...p, z: Math.max(0, m) }))} />
        </div>
      ) : null}

      {isOnTop(p) && (
        <p className="my-1.5 text-sm text-[var(--muted)]">
          {(() => {
            const s = surfaceAt(ctx, placements, p);
            return s.name ? (
              <>
                Sits on the <b className="text-[var(--fg)]">{s.name}</b> at {cm(s.z)} cm.
              </>
            ) : (
              "Sits on the floor. Drag it onto a table or shelf to put it on top."
            );
          })()}
        </p>
      )}

      <ul className="mt-2 space-y-1">
        {lines.map((l) => (
          <StatusRow key={l.text} level={l.level} text={l.text} />
        ))}
      </ul>
      <p className="pointer-coarse:hidden mt-2 hidden text-xs text-[var(--muted)] md:block">Arrow keys move it 1 cm (Shift: 10 cm), R turns it.</p>

      {p.style === "teddy" && (
        <>
          <H2>Teddy setup</H2>
          <Segmented label="Teddy setup" options={TEDDY} value={teddyCfg(p.params)} onChange={(k) => teddyCfg(p.params) !== k && onApply(setTeddyCfg(p, k), true)} />
          <Note>Bed and pit fold out to 200 × 200 cm.</Note>
        </>
      )}
      {p.kind === "pipe" && (
        <div>
          <H2>Modules</H2>
          <Note>Left to right, facing it.</Note>
          {pipeModules(p.params).map((m, i) => (
            <div key={i} className="my-1 flex items-center gap-2">
              <span className="min-w-0 flex-1 text-sm">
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

      <H2>Colour</H2>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Colour">
        {COLORS.map((c) => (
          <Swatch key={c} color={c} label={`Colour ${c}`} on={p.color.toLowerCase() === c} onClick={() => onApply({ ...p, color: c })} />
        ))}
      </div>
      {extra.length > 0 && (
        <>
          <p className="mt-2 mb-1 text-xs text-[var(--muted)]">Colours from My furniture</p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Colours from My furniture">
            {extra.map((c) => (
              <Swatch key={c.color} color={c.color} label={`Colour of ${c.name}`} on={p.color.toLowerCase() === c.color} onClick={() => onApply({ ...p, color: c.color })} />
            ))}
          </div>
        </>
      )}

      <div className="mt-4 flex">
        <Field type="text" label="Name" value={p.name} maxLength={60} onCommit={(v) => onApply({ ...p, name: v.trim().slice(0, 60) || "Item" })} />
      </div>
      <Btn className="mt-3 w-full" onClick={onSaveToLibrary} disabled={savingToLibrary}>
        {inLib ? "Update in My furniture" : "Save to My furniture"}
      </Btn>
    </div>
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
      className={`size-11 cursor-pointer rounded-full border-2 ${on ? "border-[var(--surface)] ring-2 ring-[var(--accent)]" : "border-[var(--line)]"}`}
      style={{ background: color }}
    />
  );
}

function StatusRow({ level, text }: StatusLine) {
  return (
    <li className={`flex gap-2 text-sm ${level === "bad" ? "text-[var(--danger)]" : level === "ok" ? "text-[var(--muted)]" : ""}`}>
      <Dot level={level} className="mt-1.5" />
      <span>
        {level !== "ok" && <span className="sr-only">{level === "bad" ? "Problem: " : "Check: "}</span>}
        {text}
      </span>
    </li>
  );
}
