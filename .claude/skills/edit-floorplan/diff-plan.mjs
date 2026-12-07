#!/usr/bin/env node
/**
 * Field-by-field diff of two seed plans (floor:get output or data/plan/*.json), to show the user exactly what an edit
 * changes. floor:put --dry-run only lists which ids changed; this shows how.
 *
 *   node .claude/skills/edit-floorplan/diff-plan.mjs before.json after.json
 *
 * Rooms are matched by `key`, walls/fixtures/openings by `id`. `roomId`, `version` and `ownerEmail` are ignored
 * because they differ between files of different environments.
 */
import { readFileSync } from "node:fs";

const [a, b] = process.argv.slice(2).map((f) => JSON.parse(readFileSync(f, "utf8")));
if (!a || !b) {
  console.error("Usage: diff-plan.mjs before.json after.json");
  process.exit(2);
}

const IGNORE = new Set(["roomId", "ownerEmail", "version"]);
const show = (v) => (v === undefined ? "—" : JSON.stringify(v));
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
let n = 0;

function fields(label, x, y) {
  const keys = [...new Set([...Object.keys(x ?? {}), ...Object.keys(y ?? {})])].filter((k) => !IGNORE.has(k));
  for (const k of keys) {
    if (k === "openings") continue;
    if (!same(x?.[k], y?.[k])) {
      console.log(`  ~ ${label}.${k}: ${show(x?.[k])} → ${show(y?.[k])}`);
      n++;
    }
  }
}

function list(what, xs, ys, idOf) {
  const before = new Map((xs ?? []).map((x) => [idOf(x), x]));
  const after = new Map((ys ?? []).map((y) => [idOf(y), y]));
  for (const [id, x] of before) {
    if (!after.has(id)) {
      console.log(`  - ${what} ${id}: ${show(x.rect ?? x.rects ?? [x.from, x.to])}`);
      n++;
    }
  }
  for (const [id, y] of after) {
    if (!before.has(id)) {
      console.log(`  + ${what} ${id}: ${show(y)}`);
      n++;
    } else fields(`${what} ${id}`, before.get(id), y);
  }
}

if (a.name !== b.name) console.log(`  ! name differs: ${show(a.name)} → ${show(b.name)} (floor:put saves by name)`);
fields("ceiling", a.ceiling, b.ceiling);
list("room", a.rooms, b.rooms, (r) => r.key);
list("wall", a.walls, b.walls, (w) => w.id);
const openings = (p) => (p.walls ?? []).flatMap((w) => (w.openings ?? []).map((o) => ({ wall: w.id, ...o })));
list("opening", openings(a), openings(b), (o) => o.id);
list("fixture", a.fixtures, b.fixtures, (f) => f.id);
console.log(n ? `${n} change(s).` : "No changes.");
