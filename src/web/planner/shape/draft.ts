/**
 * The shape editor's draft: validation before saving and "re-apply my room's changes" after a save conflict.
 * Pure functions over FloorPlans.
 */
import { z } from "zod";
import { FloorPlanSchema, type FloorPlan } from "../../../shared/plan.ts";
import { clipRect } from "../geometry/rect.ts";
import { openingProblems } from "./geom.ts";

/**
 * Validates a draft: the zod schema (ids, rectangles, ranges) plus geometry the schema doesn't check (openings
 * inside their walls and not overlapping, rooms not overlapping each other). Returns the parsed plan or the
 * problems in plain words.
 */
export function validateDraft(plan: FloorPlan): { ok: true; plan: FloorPlan } | { ok: false; errors: string[] } {
  const parsed = FloorPlanSchema.safeParse(plan);
  const errors: string[] = [];
  if (!parsed.success) {
    for (const issue of parsed.error.issues) errors.push(describeIssue(plan, issue));
  }
  for (const w of plan.walls) errors.push(...openingProblems(w));
  for (let i = 0; i < plan.rooms.length; i++) {
    for (let j = i + 1; j < plan.rooms.length; j++) {
      const a = plan.rooms[i]!;
      const b = plan.rooms[j]!;
      const hit = a.rects.some((p) => b.rects.some((q) => {
        const c = clipRect(p, q);
        return c != null && (c[2] - c[0]) * (c[3] - c[1]) > 1e-4;
      }));
      if (hit) errors.push(`${a.label ?? a.key} overlaps ${b.label ?? b.key}`);
    }
  }
  const unique = [...new Set(errors)];
  if (unique.length || !parsed.success) return { ok: false, errors: unique.length ? unique : [z.prettifyError(parsed.error!)] };
  return { ok: true, plan: parsed.data };
}

/** "walls › 3 › rect: A rectangle needs x0 < x1…" → "Wall w-z1-west: A rectangle needs x0 < x1…". */
function describeIssue(plan: FloorPlan, issue: z.core.$ZodIssue): string {
  const p = issue.path;
  const at = (list: string, i: unknown): string | null => {
    if (typeof i !== "number") return null;
    if (list === "rooms") return `Room ${plan.rooms[i]?.key ?? i + 1}`;
    if (list === "walls") return `Wall ${plan.walls[i]?.id ?? i + 1}`;
    if (list === "fixtures") return `Fixture ${plan.fixtures[i]?.name ?? plan.fixtures[i]?.id ?? i + 1}`;
    return null;
  };
  let where = p.length >= 2 ? at(String(p[0]), p[1]) : null;
  if (where && p[0] === "walls" && p[2] === "openings" && typeof p[3] === "number" && typeof p[1] === "number") {
    const o = plan.walls[p[1]]?.openings[p[3]];
    where = `${o?.name ?? o?.id ?? "Opening"} in ${where}`;
  }
  const field = p.slice(where ? (p[2] === "openings" ? 4 : 2) : 0).join(" › ");
  return [where, field].filter(Boolean).join(", ") + (where || field ? ": " : "") + issue.message;
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** What changed between two versions of a list of things with ids. */
function diffById<T>(base: readonly T[], next: readonly T[], id: (t: T) => string) {
  const b = new Map(base.map((t) => [id(t), t]));
  const n = new Map(next.map((t) => [id(t), t]));
  const changed = new Set<string>();
  for (const [k, v] of n) if (!b.has(k) || !same(b.get(k), v)) changed.add(k);
  for (const k of b.keys()) if (!n.has(k)) changed.add(k);
  return { changed, b, n };
}

/** Applies the base → draft changes of a list onto the server's list; mine wins. Returns names overwritten. */
function applyList<T>(base: readonly T[], draft: readonly T[], server: readonly T[], id: (t: T) => string, what: string): { list: T[]; overwritten: string[] } {
  const { changed, b, n } = diffById(base, draft, id);
  const overwritten: string[] = [];
  const list: T[] = [];
  const done = new Set<string>();
  for (const s of server) {
    const k = id(s);
    if (!changed.has(k)) {
      list.push(s);
      continue;
    }
    // They changed it too (since the base): mine replaces theirs.
    if (!same(b.get(k), s)) overwritten.push(`${what} ${k}`);
    done.add(k);
    const mine = n.get(k);
    if (mine) list.push(mine);
  }
  for (const k of changed) {
    if (done.has(k)) continue;
    const mine = n.get(k);
    if (!mine) continue; // I deleted it and it's gone on the server too
    if (b.has(k)) overwritten.push(`${what} ${k} (deleted by them)`);
    list.push(mine);
  }
  return { list, overwritten };
}

/**
 * After a save conflict: puts my changes (base → draft) on top of the server's version. For the edited room its
 * rectangles, ceiling and finish are taken from my draft; walls and fixtures I added, changed or deleted are
 * added, replaced or deleted in theirs; a changed floor ceiling replaces theirs. Everything else stays as they
 * saved it. `overwritten` names the things both of us changed (mine wins).
 */
export function reapplyRoomChanges(base: FloorPlan, draft: FloorPlan, server: FloorPlan, roomKey: string): { plan: FloorPlan; overwritten: string[] } {
  const overwritten: string[] = [];
  const mineRoom = draft.rooms.find((r) => r.key === roomKey);
  const baseRoom = base.rooms.find((r) => r.key === roomKey);
  const theirRoom = server.rooms.find((r) => r.key === roomKey);
  let rooms = server.rooms;
  if (mineRoom && theirRoom) {
    const pick = { rects: mineRoom.rects, ceiling: mineRoom.ceiling, finish: mineRoom.finish };
    const theirPick = { rects: theirRoom.rects, ceiling: theirRoom.ceiling, finish: theirRoom.finish };
    const basePick = baseRoom && { rects: baseRoom.rects, ceiling: baseRoom.ceiling, finish: baseRoom.finish };
    if (!same(basePick, pick) && !same(basePick, theirPick) && !same(pick, theirPick)) overwritten.push(`room ${roomKey}`);
    rooms = server.rooms.map((r) => {
      if (r.key !== roomKey) return r;
      const next = { ...r, rects: mineRoom.rects, finish: mineRoom.finish };
      if (mineRoom.ceiling) next.ceiling = mineRoom.ceiling;
      else delete next.ceiling;
      return next;
    });
  }
  const walls = applyList(base.walls, draft.walls, server.walls, (w) => w.id, "wall");
  const fixtures = applyList(base.fixtures, draft.fixtures, server.fixtures, (f) => f.id, "fixture");
  let ceiling = server.ceiling;
  if (!same(base.ceiling, draft.ceiling)) {
    if (!same(base.ceiling, server.ceiling) && !same(server.ceiling, draft.ceiling)) overwritten.push("floor ceiling");
    ceiling = draft.ceiling;
  }
  return {
    plan: { ...server, ceiling, rooms, walls: walls.list, fixtures: fixtures.list },
    overwritten: [...overwritten, ...walls.overwritten, ...fixtures.overwritten],
  };
}

/** True when the draft differs from the plan it started from. */
export const isDirty = (base: FloorPlan, draft: FloorPlan): boolean => base !== draft && !same(base, draft);
