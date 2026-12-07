/** Pure helpers that create and change placements (the artifact's addItem, fromLib, Teddy setup, pipe modules…). */
import type { FurnitureModel, FurnitureModelInput, Placement } from "../../../shared/plan.ts";
import { COLORS, type CatalogItem, WZ } from "../catalog.ts";
import { findFreeSpot, findTop, findWallSpot, inPlacement, isFloorPiece, isOnTop, isWallKind, type RoomContext } from "../geometry.ts";
import { pipeModules, type PipeModule } from "../kinds/pipe.ts";

let seq = 0;
/** A new placement id (letters and digits, unique enough within a layout). */
export function newPieceId(): string {
  seq = (seq + 1) % 1296;
  return `p${Date.now().toString(36)}${seq.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

export function fromCatalog(item: CatalogItem): Placement {
  return { id: newPieceId(), modelId: null, kind: item.kind, name: item.name, w: item.w, d: item.d, h: item.h, color: item.color, params: {}, x: 0, y: 0, rot: 0, z: null };
}

export function fromModel(m: FurnitureModel): Placement {
  return {
    id: newPieceId(),
    modelId: m.id,
    kind: m.kind,
    ...(m.style ? { style: m.style } : {}),
    name: m.name,
    w: m.w,
    d: m.d,
    h: m.h,
    color: m.color,
    params: structuredClone(m.params ?? {}),
    x: 0,
    y: 0,
    rot: 0,
    z: null,
  };
}

/**
 * Puts a new piece somewhere sensible (the artifact's addItem with auto): wall pieces against a free wall,
 * on-top pieces on the selected piece or a free table-like surface, everything else on the nearest free spot.
 */
export function autoPlace(ctx: RoomContext, placements: readonly Placement[], p: Placement, selected?: Placement | null): Placement {
  if (isWallKind(p)) return findWallSpot(ctx, placements, { ...p, z: p.z ?? WZ[p.kind] ?? null });
  if (isOnTop(p)) {
    const top = findTop(ctx, placements, p, selected);
    if (top) return top;
    let q = findFreeSpot(ctx, placements, p);
    for (let k = 0; k < 40 && placements.some((o) => isFloorPiece(o) && inPlacement(o, q.x, q.y)); k++) q = { ...q, x: q.x - 0.15, y: q.y + 0.07 };
    return q;
  }
  return findFreeSpot(ctx, placements, p);
}

/** A copy 25 cm to the south-east (the artifact's Duplicate). */
export function duplicate(p: Placement): Placement {
  return { ...structuredClone(p), id: newPieceId(), x: +(p.x + 0.25).toFixed(3), y: +(p.y + 0.25).toFixed(3) };
}

export type TeddyCfg = "sofa" | "bed" | "pit";
/** Teddy setup: bed and pit pull the top mattress forward, so the footprint grows to 2 m deep keeping the back edge. */
export function setTeddyCfg(p: Placement, cfg: TeddyCfg): Placement {
  const nd = cfg === "sofa" ? 1.0 : 2.0;
  const dd = (nd - p.d) / 2;
  // Front direction (+v) in plan coordinates for rot: (-sin, cos).
  const fx = -Math.sin(p.rot);
  const fy = Math.cos(p.rot);
  return {
    ...p,
    x: Math.round((p.x + fx * dd) * 100) / 100,
    y: Math.round((p.y + fy * dd) * 100) / 100,
    d: nd,
    h: cfg === "sofa" ? 0.7 : 0.53,
    params: { ...p.params, cfg },
  };
}

const mw = (p: Placement) => (typeof p.params.mw === "number" && p.params.mw > 0 ? p.params.mw : 0.9);
function withMods(p: Placement, mods: PipeModule[]): Placement {
  return { ...p, w: +(mw(p) * mods.length).toFixed(3), params: { ...p.params, mods, mw: mw(p) } };
}
export const pipeAddModule = (p: Placement, m: PipeModule) => withMods(p, [...pipeModules(p.params), m]);
export function pipeRemoveModule(p: Placement, i: number): Placement {
  const mods = pipeModules(p.params);
  return mods.length > 1 ? withMods(p, mods.filter((_, k) => k !== i)) : p;
}
export const pipeMirror = (p: Placement) => withMods(p, pipeModules(p.params).toReversed());
export const pipeModuleWidth = mw;

/** Rail height (top of the rail above the floor) → the bottom edge `z`; clothes length keeps the rail where it is. */
export const setRailHeight = (p: Placement, top: number): Placement => ({ ...p, z: Math.max(0, +(top - p.h).toFixed(3)) });
export function setClothesLength(p: Placement, base: number, len: number): Placement {
  const top = base + p.h;
  const h = Math.max(0.2, len);
  return { ...p, h, z: Math.max(0, +(top - h).toFixed(3)) };
}

/** A key for a new My-furniture model from its name: "pipe-wardrobe-k3f9". */
export function modelKey(name: string): string {
  const base = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30);
  return `${base || "piece"}-${Math.random().toString(36).slice(2, 6)}`;
}

/** The look of a placement as My-furniture fields (Save to / Update in My furniture). */
export function lookOf(p: Placement) {
  return { kind: p.kind, name: p.name, w: p.w, d: p.d, h: p.h, color: p.color, params: p.params, style: p.style ?? null };
}

export function newModelInput(p: Placement): FurnitureModelInput {
  const { style, ...look } = lookOf(p);
  return { key: modelKey(p.name), ...look, ...(style ? { style } : {}), status: "considering" };
}

/** Colours from My furniture that aren't swatches yet (the artifact's "Colours from My furniture"). */
export function furnitureColors(models: readonly Pick<FurnitureModel, "color" | "name">[]): { color: string; name: string }[] {
  const seen = new Set(COLORS.map((c) => c.toLowerCase()));
  const out: { color: string; name: string }[] = [];
  for (const m of models) {
    const c = m.color.toLowerCase();
    if (/^#[0-9a-f]{6}$/.test(c) && !seen.has(c)) {
      seen.add(c);
      out.push({ color: c, name: m.name });
    }
  }
  return out;
}
