#!/usr/bin/env node
/**
 * Reads and writes floor plans, My furniture and room layouts in a D1 database, validated with the zod contract in
 * src/shared/plan.ts (Node 24 strips the TypeScript types on import). See docs/plan-data.md.
 *
 *   node scripts/plan-data.mjs <command> [args] --env dev|int|prod [--dry-run]
 *
 * dev is the local database `cf dev` serves (`--local --mode development`); int and prod are the remote databases.
 * Every statement goes through `cf d1 raw`; writes are sent as one batch, which D1 runs as one transaction.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { z } from "zod";
import { FloorPlanSchema, FurnitureModelInputSchema, FURNITURE_KINDS, PlacementSchema } from "../src/shared/plan.ts";
import { newProblems, planProblems } from "../src/web/planner/shape/problems.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const ENVS = {
  dev: { mode: "development", local: true },
  int: { mode: "integration", local: false },
  prod: { mode: "production", local: false },
};
/** Zimmer 1 artifact coordinates → floor coordinates. */
const Z1_OFFSET = [9.91, 0.87];
/** Library ids of the Zimmer 1 artifact → My-furniture keys in data/furniture. */
const ARTIFACT_LIDS = { pipe1: "pipe-wardrobe", teddy1: "teddy-sofa", papp1: "pappbett", nessino1: "nessino" };
/** Door ids of the Zimmer 1 artifact (`s.shut`) → opening ids in data/plan/floor-1.json. */
const ARTIFACT_DOORS = { w: "z1-door-w", e: "z1-door-e" };
const HISTORY_LIMIT = 50;

const USAGE = `Usage: node scripts/plan-data.mjs <command> [args] --env dev|int|prod [--dry-run]

Commands
  rooms:list                          Rooms (id, name, owner, floor) and people
  floor:get <floorName|id> [--out f]  Write a floor as a seed plan (stdout without --out)
  floor:put <file>                    Save a seed plan: resolve rooms by name, create missing ones, new version
      [--expect-version N] [--force]  Aborts if the floor isn't at the file's "version" (or N) any more, or if
                                      the plan has new geometry problems; --force saves anyway
  furniture:upsert <file...>          Insert or update My-furniture models by key (each file: an object or an array)
  layout:put <room> <file>            Save a layout {name, placements, closedDoors} for a room (upsert by name)
  layout:import <room> <file>         Import a Zimmer 1 artifact layout code {zimmer1:1, items, mine, s}
      [--name "…"] [--mine] [--offset x,y]

<room> is a room id, a room name (case-insensitive) or a plan room key such as z1.
Options: --dry-run prints the summary and the SQL without writing; --activate makes a saved layout the active one.`;

/* ---------------------------------------------------------------------------------------------------------------- */

function die(msg) {
  console.error(msg);
  process.exit(1);
}

const norm = (s) => String(s).normalize("NFC").replace(/[‘’ʼ]/g, "'").trim().toLowerCase();

/** An SQL literal. Strings are quoted with '' escaping, so no value can end the literal. */
function lit(v) {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "boolean") return v ? "1" : "0";
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new Error(`Not a finite number: ${v}`);
    return String(v);
  }
  if (typeof v === "string") {
    if (v.includes("\0")) throw new Error("Strings may not contain NUL characters");
    return `'${v.replaceAll("'", "''")}'`;
  }
  throw new Error(`Can't write ${typeof v} as SQL`);
}

const json = (v) => lit(JSON.stringify(v));

class Db {
  constructor(envName, dryRun) {
    const env = ENVS[envName];
    if (!env) die(`--env must be one of: ${Object.keys(ENVS).join(", ")}`);
    const all = JSON.parse(readFileSync(join(ROOT, "environments.json"), "utf8"));
    const id = all[env.mode]?.d1Id;
    if (!id) die(`environments.json: ${env.mode}.d1Id is not set`);
    this.envName = envName;
    this.id = id;
    this.mode = env.mode;
    this.local = env.local;
    this.dryRun = dryRun;
    const localCf = join(ROOT, "node_modules", ".bin", "cf");
    this.bin = existsSync(localCf) ? localCf : "cf";
  }

  cf(extra) {
    const args = ["d1", "raw", this.id, "--mode", this.mode, ...(this.local ? ["--local"] : []), ...extra];
    const r = spawnSync(this.bin, args, { cwd: ROOT, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
    if (r.error) throw r.error;
    if (r.status !== 0) throw new Error(`cf d1 raw failed (${this.envName}):\n${(r.stderr || r.stdout).trim()}`);
    let out;
    try {
      out = JSON.parse(r.stdout);
    } catch {
      throw new Error(`Unexpected output from cf d1 raw:\n${r.stdout.slice(0, 2000)}`);
    }
    return out.map((res) => {
      if (res.success === false) throw new Error(`D1 error: ${JSON.stringify(res.errors ?? res)}`);
      const { columns = [], rows = [] } = res.results ?? {};
      return rows.map((row) => Object.fromEntries(columns.map((c, i) => [c, row[i]])));
    });
  }

  /** Runs one read-only statement and returns its rows as objects. */
  query(sql) {
    return this.cf(["--sql", sql])[0] ?? [];
  }

  /** Runs statements as one batch (one transaction). Prints them instead with --dry-run. */
  write(statements, what) {
    if (this.dryRun) {
      console.log(`\n-- dry run: would run on ${this.envName} (${what}):`);
      for (const s of statements) console.log(`${shorten(s)};`);
      return null;
    }
    const dir = mkdtempSync(join(tmpdir(), "plan-data-"));
    try {
      const file = join(dir, "batch.json");
      writeFileSync(file, JSON.stringify(statements.map((sql) => ({ sql }))));
      return this.cf(["--batch", `@${file}`]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  people() {
    return this.query("SELECT id, name, email FROM people ORDER BY sort, id");
  }

  rooms() {
    // rooms.floor_id only exists from migration 0004 on; SELECT * works before it too.
    return this.query("SELECT * FROM rooms ORDER BY sort, id");
  }

  hasTable(name) {
    return this.query(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ${lit(name)}`).length > 0;
  }

  floors() {
    if (!this.hasTable("floors")) return [];
    return this.query("SELECT id, name, sort, plan_json, version FROM floors ORDER BY sort, id").map((f) => ({
      ...f,
      plan: JSON.parse(f.plan_json),
    }));
  }
}

/** Long string literals (plan JSON) are cut in printed SQL so a dry run stays readable. */
function shorten(sql) {
  return sql.replace(/'((?:[^']|'')*)'/g, (m, body) => (body.length > 160 ? `'${body.slice(0, 120)}…' /* ${body.length} chars */` : m));
}

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    die(`Can't read ${file}: ${e.message}`);
  }
}

function parseOrDie(schema, value, what) {
  const r = schema.safeParse(value);
  if (!r.success) die(`${what} is not valid:\n${z.prettifyError(r.error)}`);
  return r.data;
}

function personByEmail(people, email) {
  if (!email) return null;
  const p = people.find((x) => norm(x.email) === norm(email));
  if (!p) console.warn(`! No person with e-mail ${email} in this database; owner left empty.`);
  return p ?? null;
}

/** A room by id, by name (case-insensitive, ’ = ') or by a plan room key/label on any floor. */
function resolveRoom(db, ref) {
  const rooms = db.rooms();
  if (/^\d+$/.test(ref)) {
    const r = rooms.find((x) => x.id === Number(ref));
    if (r) return r;
  }
  const byName = rooms.find((x) => norm(x.name) === norm(ref));
  if (byName) return byName;
  for (const f of db.floors()) {
    const pr = f.plan.rooms?.find((r) => r.key === ref || (r.label && norm(r.label) === norm(ref)));
    if (pr?.roomId) {
      const r = rooms.find((x) => x.id === pr.roomId);
      if (r) return r;
    }
  }
  die(`No room "${ref}". Known rooms: ${rooms.map((r) => r.name).join(", ")}`);
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* rooms:list                                                                                                        */

function roomsList(db) {
  const people = db.people();
  const rooms = db.rooms();
  const floors = db.floors();
  const pName = (id) => people.find((p) => p.id === id)?.name ?? "";
  console.log(`Rooms (${db.envName}):`);
  console.table(
    rooms.map((r) => ({
      id: r.id,
      name: r.name,
      person: pName(r.person_id),
      floor: r.floor_id == null ? "" : (floors.find((f) => f.id === r.floor_id)?.name ?? `#${r.floor_id}`),
    })),
  );
  console.log("People:");
  console.table(people.map((p) => ({ id: p.id, name: p.name, email: p.email })));
  if (floors.length) {
    console.log("Floors:");
    console.table(floors.map((f) => ({ id: f.id, name: f.name, version: f.version, rooms: f.plan.rooms.length })));
  }
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* floor:get                                                                                                         */

function findFloor(floors, ref) {
  return floors.find((f) => String(f.id) === String(ref)) ?? floors.find((f) => norm(f.name) === norm(ref));
}

function floorGet(db, ref, out) {
  const floors = db.floors();
  const floor = findFloor(floors, ref);
  if (!floor) die(`No floor "${ref}". Floors: ${floors.map((f) => `${f.id} ${f.name}`).join(", ") || "none"}`);
  const rooms = db.rooms();
  const { schema, ceiling, walls, fixtures } = floor.plan;
  const seed = {
    name: floor.name,
    version: floor.version,
    schema,
    ceiling,
    rooms: floor.plan.rooms.map(({ key, roomId, ...rest }) => ({
      key,
      roomName: roomId == null ? null : (rooms.find((r) => r.id === roomId)?.name ?? null),
      roomId,
      ...rest,
    })),
    walls,
    fixtures,
  };
  const text = `${JSON.stringify(seed, null, 2)}\n`;
  if (out) {
    writeFileSync(out, text);
    console.log(`Wrote floor "${floor.name}" (id ${floor.id}, version ${floor.version}) to ${out}`);
  } else process.stdout.write(text);
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* floor:put                                                                                                         */

const stable = (v) =>
  JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x));

function diffById(before, after, idOf) {
  const a = new Map(before.map((x) => [idOf(x), x]));
  const b = new Map(after.map((x) => [idOf(x), x]));
  return {
    added: [...b.keys()].filter((k) => !a.has(k)),
    removed: [...a.keys()].filter((k) => !b.has(k)),
    changed: [...b.keys()].filter((k) => a.has(k) && stable(a.get(k)) !== stable(b.get(k))),
  };
}

function planDiff(before, after) {
  const prev = before ?? { rooms: [], walls: [], fixtures: [] };
  const openings = (p) => p.walls.flatMap((w) => w.openings.map((o) => ({ ...o, wall: w.id })));
  const wallShape = (w) => ({ ...w, openings: undefined });
  return {
    ceiling: before ? stable(before.ceiling) !== stable(after.ceiling) : true,
    rooms: diffById(prev.rooms, after.rooms, (r) => r.key),
    walls: diffById(prev.walls.map(wallShape), after.walls.map(wallShape), (w) => w.id),
    openings: diffById(openings(prev), openings(after), (o) => o.id),
    fixtures: diffById(prev.fixtures, after.fixtures, (f) => f.id),
  };
}

function printDiff(d) {
  let any = d.ceiling;
  console.log(`  ceiling: ${d.ceiling ? "changed" : "unchanged"}`);
  for (const what of ["rooms", "walls", "openings", "fixtures"]) {
    const { added, changed, removed } = d[what];
    const n = added.length + changed.length + removed.length;
    any ||= n > 0;
    if (!n) {
      console.log(`  ${what}: unchanged`);
      continue;
    }
    const part = (sign, ids) => (ids.length ? `${sign}${ids.length} (${ids.join(", ")})` : null);
    console.log(`  ${what}: ${[part("+", added), part("~", changed), part("-", removed)].filter(Boolean).join("  ")}`);
  }
  return any;
}

/**
 * The version floor:put expects the floor to be at: `--expect-version`, else the file's `version` (floor:get writes
 * it). A mismatch is an error unless `force`; no expected version (a hand-written seed) only warns.
 */
export function versionCheck({ current, seedVersion, expectVersion, force }) {
  const expected = expectVersion ?? (Number.isInteger(seedVersion) ? seedVersion : undefined);
  if (!current) return {};
  if (expected === undefined) {
    return {
      warning: `No "version" in the file (or --expect-version): saving over version ${current.version} without checking that nobody changed the floor since it was read.`,
    };
  }
  if (expected !== current.version) {
    if (force) return { warning: `The floor changed since you read it (v${expected} → v${current.version}); --force saves over it.` };
    return { error: `floor changed since you read it: v${expected} → v${current.version}; run floor:get again and re-apply your edit (or pass --force)` };
  }
  return {};
}

/** Plan rooms whose app room is already on another floor (a room can only be on one floor). */
export function roomsOnOtherFloors(plan, rooms, floors, floorId) {
  return plan.rooms.flatMap((r) => {
    const room = r.roomId == null ? null : rooms.find((x) => x.id === r.roomId);
    if (!room || room.floor_id == null || room.floor_id === floorId) return [];
    const floor = floors.find((f) => f.id === room.floor_id)?.name ?? `floor #${room.floor_id}`;
    return [`room "${r.key}" → ${room.name} is already on ${floor}`];
  });
}

/** Geometry problems (openings, overlapping rooms): the ones the current plan doesn't have yet, and the old ones. */
export function geometryCheck(plan, currentPlan) {
  const added = newProblems(plan, currentPlan);
  const old = planProblems(plan).filter((p) => !added.includes(p));
  return { added, old };
}

/** The INSERT for a room that floor:put creates; its owner (person_id) comes from the seed's ownerEmail. */
export function roomInsert(c) {
  return `INSERT INTO rooms (name, person_id, sort) VALUES (${lit(c.name)}, ${lit(c.owner?.id ?? null)}, (SELECT COALESCE(MAX(sort), 0) + 1 FROM rooms))`;
}

function floorPut(db, file, opts = {}) {
  const seed = readJson(file);
  const name = typeof seed.name === "string" ? seed.name.trim() : "";
  if (!name) die(`${file}: the seed plan needs a "name", e.g. "1st floor"`);
  if (!Array.isArray(seed.rooms)) die(`${file}: "rooms" must be an array`);

  const people = db.people();
  const rooms = db.rooms();
  const floors = db.floors();
  const current = floors.find((f) => norm(f.name) === norm(name));
  const check = versionCheck({ current, seedVersion: seed.version, expectVersion: opts.expectVersion, force: opts.force });
  if (check.error) die(`${file}: ${check.error}`);
  if (check.warning) console.warn(`! ${check.warning}`);

  // Resolve every plan room to an app room. Missing rooms get placeholder ids until they're created.
  const PLACEHOLDER = 900_000_000;
  const toCreate = [];
  const planRooms = seed.rooms.map((r, i) => {
    const { roomName, ownerEmail, ...rest } = r;
    if (roomName === undefined) return rest; // roomId as given (or null)
    if (roomName === null) return { ...rest, roomId: null };
    const match = rooms.find((x) => norm(x.name) === norm(roomName));
    if (match) {
      const owner = personByEmail(people, ownerEmail);
      if (ownerEmail && owner && match.person_id !== owner.id) {
        console.warn(`! Room "${match.name}" belongs to someone else than ${ownerEmail}; not changed (do it in the app).`);
      }
      return { ...rest, roomId: match.id };
    }
    const id = PLACEHOLDER + i;
    toCreate.push({ placeholder: id, name: String(roomName).trim(), owner: personByEmail(people, ownerEmail) });
    return { ...rest, roomId: id };
  });

  const build = (roomsList) =>
    parseOrDie(
      FloorPlanSchema,
      { schema: seed.schema, ceiling: seed.ceiling, rooms: roomsList, walls: seed.walls, fixtures: seed.fixtures },
      `${file}`,
    );
  let plan = build(planRooms);
  for (const r of plan.rooms) {
    if (r.roomId != null && r.roomId < PLACEHOLDER && !rooms.some((x) => x.id === r.roomId)) {
      die(`${file}: room "${r.key}" names room id ${r.roomId}, which doesn't exist in ${db.envName}`);
    }
  }
  const elsewhere = roomsOnOtherFloors(plan, rooms, floors, current?.id ?? null);
  if (elsewhere.length) die(`${file}: a room can only be on one floor:\n  ${elsewhere.join("\n  ")}`);
  const geometry = geometryCheck(plan, current?.plan);
  for (const p of geometry.old) console.warn(`! Already in the plan: ${p}`);
  for (const p of geometry.added) console.warn(`! New problem: ${p}`);
  if (geometry.added.length && !opts.force) {
    if (db.dryRun) console.warn("! Saving would stop here: fix the problems above or pass --force.");
    else die(`${file}: the plan has ${geometry.added.length} new geometry problem(s); fix them or pass --force.`);
  }

  // Summary
  const roomLabel = (id) => rooms.find((x) => x.id === id)?.name ?? toCreate.find((c) => c.placeholder === id)?.name ?? `#${id}`;
  const nextVersion = current ? current.version + 1 : 1;
  console.log(
    `Floor "${name}" on ${db.envName}: ${current ? `version ${current.version} → ${nextVersion}` : "new floor, version 1"}`,
  );
  const changed = printDiff(planDiff(current?.plan, plan));
  if (current && !changed) console.log("  Nothing changed in the plan (a new version is saved anyway).");
  console.log("  App rooms:");
  for (const r of plan.rooms) {
    const tag = r.roomId == null ? "(no app room)" : toCreate.some((c) => c.placeholder === r.roomId) ? "(will be created)" : `(id ${r.roomId})`;
    console.log(`    ${r.key.padEnd(8)} → ${r.roomId == null ? (r.label ?? "") : roomLabel(r.roomId)} ${tag}`);
  }
  const linked = new Set(plan.rooms.map((r) => r.roomId).filter((x) => x != null));
  const unlinked = current ? rooms.filter((r) => r.floor_id === current.id && !linked.has(r.id)) : [];
  for (const r of unlinked) console.log(`    removed from this floor: ${r.name} (id ${r.id})`);

  // Create missing rooms first, then swap placeholders for their ids.
  if (toCreate.length) {
    db.write(
      toCreate.map(roomInsert),
      `create ${toCreate.length} room(s)`,
    );
    if (!db.dryRun) {
      const fresh = db.rooms();
      const ids = new Map(
        toCreate.map((c) => {
          const made = fresh.filter((x) => x.name === c.name).sort((a, b) => b.id - a.id)[0];
          if (!made) die(`Room "${c.name}" was not created`);
          return [c.placeholder, made.id];
        }),
      );
      plan = build(planRooms.map((r) => (ids.has(r.roomId) ? { ...r, roomId: ids.get(r.roomId) } : r)));
    }
  }

  const planJson = json(plan);
  const idsJson = json([...new Set(plan.rooms.map((r) => r.roomId).filter((x) => x != null))]);
  let statements;
  if (!current) {
    // As POST /api/floors: last_insert_rowid() stays the new floor until the history insert.
    statements = [
      `INSERT INTO floors (name, sort, plan_json, version, updated_by) VALUES (${lit(name)}, (SELECT COALESCE(MAX(sort), 0) + 1 FROM floors), ${planJson}, 1, NULL)`,
      `UPDATE rooms SET floor_id = last_insert_rowid() WHERE id IN (SELECT value FROM json_each(${idsJson}))`,
      `INSERT INTO floor_plan_history (floor_id, version, plan_json, updated_by) SELECT id, version, plan_json, updated_by FROM floors WHERE id = last_insert_rowid()`,
    ];
  } else {
    // As PUT /api/floors/:id/plan: the history row's UNIQUE (floor_id, version) rolls back a concurrent save.
    const id = current.id;
    statements = [
      `INSERT INTO floor_plan_history (floor_id, version, plan_json, updated_by) VALUES (${id}, ${nextVersion}, ${planJson}, NULL)`,
      `UPDATE floors SET plan_json = ${planJson}, version = ${nextVersion}, updated_by = NULL, updated_at = datetime('now') WHERE id = ${id} AND version = ${current.version}`,
      `UPDATE rooms SET floor_id = NULL WHERE floor_id = ${id} AND id NOT IN (SELECT value FROM json_each(${idsJson}))`,
      `UPDATE rooms SET floor_id = ${id} WHERE id IN (SELECT value FROM json_each(${idsJson}))`,
      `DELETE FROM floor_plan_history WHERE floor_id = ${id} AND version NOT IN (SELECT version FROM floor_plan_history WHERE floor_id = ${id} ORDER BY version DESC LIMIT ${HISTORY_LIMIT})`,
    ];
  }
  db.write(statements, current ? `save floor version ${nextVersion}` : "create floor");
  if (db.dryRun) {
    if (toCreate.length) console.log("-- (room ids 900000000+ stand for the rooms that would be created)");
    return;
  }
  const saved = db.floors().find((f) => norm(f.name) === norm(name));
  if (!saved || saved.version !== nextVersion) die(`Someone else saved "${name}" in the meantime; run floor:get and try again.`);
  console.log(`Saved floor "${name}" (id ${saved.id}) as version ${saved.version}.`);
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* furniture:upsert                                                                                                  */

function furnitureUpsert(db, files) {
  const list = files.flatMap((file) => {
    const raw = readJson(file);
    return (Array.isArray(raw) ? raw : [raw]).map((entry, i) => ({ entry, where: `${file} [${i}]` }));
  });
  const people = db.people();
  const existing = new Map(db.query("SELECT * FROM furniture_models").map((m) => [m.key, m]));
  const statements = [];
  for (const { entry, where } of list) {
    const { ownerEmail, ...rest } = entry ?? {};
    const m = parseOrDie(FurnitureModelInputSchema, rest, where);
    const owner = ownerEmail ? (personByEmail(people, ownerEmail)?.id ?? null) : m.ownerPersonId;
    const row = {
      key: m.key,
      name: m.name,
      kind: m.kind,
      style: m.style ?? null,
      w: m.w,
      d: m.d,
      h: m.h,
      color: m.color,
      params_json: JSON.stringify(m.params),
      status: m.status,
      owner_person_id: owner,
      url: m.url,
      price_cents: m.priceCents,
      item_id: m.itemId,
      notes: m.notes,
    };
    const old = existing.get(m.key);
    const changedCols = old ? Object.keys(row).filter((k) => old[k] !== row[k]) : [];
    console.log(
      `  ${m.key.padEnd(16)} ${old ? (changedCols.length ? `update (${changedCols.join(", ")})` : "unchanged") : "insert"}  ${m.name}`,
    );
    const cols = Object.keys(row);
    statements.push(
      `INSERT INTO furniture_models (${cols.join(", ")}) VALUES (${cols.map((c) => lit(row[c])).join(", ")}) ` +
        `ON CONFLICT(key) DO UPDATE SET ${cols
          .filter((c) => c !== "key")
          .map((c) => `${c} = excluded.${c}`)
          .join(", ")}, updated_at = datetime('now')`,
    );
  }
  db.write(statements, `upsert ${statements.length} furniture model(s)`);
  if (!db.dryRun) console.log(`Saved ${statements.length} furniture model(s) on ${db.envName}.`);
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* layout:put and layout:import                                                                                      */

const LayoutFileSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  ownerEmail: z.string().optional(),
  placements: z.array(z.record(z.string(), z.unknown())).max(300),
  closedDoors: z.array(z.string()).max(50).default([]),
});

/** Placements may name a My-furniture model by `modelKey` instead of `modelId`. */
function resolvePlacements(db, raw, what) {
  const models = db.query("SELECT id, key FROM furniture_models");
  const list = raw.map((p, i) => {
    const { modelKey, ...rest } = p;
    if (modelKey !== undefined) {
      const m = models.find((x) => x.key === modelKey);
      if (!m) console.warn(`! ${what}: no My-furniture model "${modelKey}"; placement "${p.id ?? i}" keeps no link.`);
      rest.modelId = m?.id ?? null;
    }
    return rest;
  });
  return parseOrDie(z.array(PlacementSchema), list, what);
}

function doorIdsFor(db, roomId) {
  for (const f of db.floors()) {
    const pr = f.plan.rooms.find((r) => r.roomId === roomId);
    if (pr) return new Set(f.plan.walls.flatMap((w) => w.openings.filter((o) => o.kind === "door").map((o) => o.id)));
  }
  return null;
}

/** Builds the statements that save one layout: update the one with this name in the room, or insert it. */
function layoutStatements(db, room, layout, { activate, existing }) {
  const old = existing.find((l) => norm(l.name) === norm(layout.name));
  const placements = json(layout.placements);
  const doors = json(layout.closedDoors);
  const owner = lit(layout.ownerId ?? null);
  const s = [];
  if (activate) s.push(`UPDATE layouts SET is_active = 0 WHERE room_id = ${room.id} AND is_active = 1`);
  if (old) {
    s.push(
      `UPDATE layouts SET placements_json = ${placements}, closed_doors_json = ${doors}, owner_person_id = COALESCE(${owner}, owner_person_id), version = version + 1, updated_by = NULL, updated_at = datetime('now')${activate ? ", is_active = 1" : ""} WHERE id = ${old.id}`,
    );
  } else {
    const active = activate ? "1" : `CASE WHEN EXISTS (SELECT 1 FROM layouts WHERE room_id = ${room.id} AND is_active = 1) THEN 0 ELSE 1 END`;
    s.push(
      `INSERT INTO layouts (room_id, name, owner_person_id, is_active, placements_json, closed_doors_json, version) VALUES (${room.id}, ${lit(layout.name)}, ${owner}, ${active}, ${placements}, ${doors}, 1)`,
    );
  }
  console.log(
    `  ${old ? `update layout "${old.name}" (id ${old.id}, version ${old.version} → ${old.version + 1})` : `new layout "${layout.name}"`}: ` +
      `${layout.placements.length} piece(s)${layout.closedDoors.length ? `, closed doors: ${layout.closedDoors.join(", ")}` : ""}`,
  );
  return s;
}

function saveLayouts(db, room, layouts, activate) {
  const existing = db.query(`SELECT id, name, version, is_active FROM layouts WHERE room_id = ${room.id}`);
  const doorIds = doorIdsFor(db, room.id);
  console.log(`Room "${room.name}" (id ${room.id}) on ${db.envName}:`);
  const statements = [];
  layouts.forEach((l, i) => {
    if (doorIds) for (const d of l.closedDoors) if (!doorIds.has(d)) console.warn(`! Layout "${l.name}": no door "${d}" on this room's floor.`);
    statements.push(...layoutStatements(db, room, l, { activate: activate && i === 0, existing }));
  });
  db.write(statements, `save ${layouts.length} layout(s)`);
  if (!db.dryRun) console.log(`Saved ${layouts.length} layout(s).`);
}

function layoutPut(db, roomRef, file, opts) {
  const room = resolveRoom(db, roomRef);
  const f = parseOrDie(LayoutFileSchema, readJson(file), file);
  const people = db.people();
  const name = opts.name ?? f.name ?? "Layout";
  saveLayouts(
    db,
    room,
    [
      {
        name,
        ownerId: personByEmail(people, f.ownerEmail)?.id ?? null,
        placements: resolvePlacements(db, f.placements, file),
        closedDoors: f.closedDoors,
      },
    ],
    opts.activate,
  );
}

const r3 = (v) => Math.round(v * 1000) / 1000;

/** One item of the Zimmer 1 artifact (local coordinates) → a placement in floor coordinates. */
function artifactItem(f, i, offset, models) {
  const kind = FURNITURE_KINDS.includes(f.type) ? f.type : "box";
  if (kind !== f.type) console.warn(`! Item "${f.n}": unknown kind "${f.type}", imported as box.`);
  const params = {};
  if (Array.isArray(f.mods)) {
    params.mods = f.mods;
    params.mw = Number(f.mw) || 0.9;
  }
  for (const k of ["cfg", "sw", "mA", "mB"]) if (f[k] != null) params[k] = f[k];
  if (f.clothes === false) params.clothes = false;
  const key = ARTIFACT_LIDS[f.lid];
  const model = key ? models.find((m) => m.key === key) : null;
  const w = kind === "pipe" && Array.isArray(f.mods) ? params.mw * f.mods.length : Number(f.w) || 1;
  return {
    id: `p${i + 1}`,
    modelId: model?.id ?? null,
    kind,
    ...(["teddy", "papp", "nessino"].includes(f.sty) ? { style: f.sty } : {}),
    name: String(f.n || "Item").slice(0, 60),
    w: r3(w),
    d: r3(Number(f.d) || 0.5),
    h: r3(Math.max(0.002, Number(f.h) || 1)),
    color: /^#[0-9a-f]{6}$/i.test(f.c ?? "") ? f.c : "#9db4c0",
    params,
    x: r3((Number(f.x) || 0) + offset[0]),
    y: r3((Number(f.y) || 0) + offset[1]),
    rot: Number(f.rot) || 0,
    z: Number.isFinite(parseFloat(f.z)) ? Number(f.z) : null,
  };
}

const closedFrom = (shut) => Object.entries(ARTIFACT_DOORS).filter(([k]) => shut?.[k]).map(([, id]) => id);

function layoutImport(db, roomRef, file, opts) {
  const code = readJson(file);
  if (!code || code.zimmer1 !== 1 || !Array.isArray(code.items)) die(`${file}: not a Zimmer 1 layout code (needs {zimmer1: 1, items: [...]})`);
  const room = resolveRoom(db, roomRef);
  const offset = opts.offset ? opts.offset.split(",").map(Number) : Z1_OFFSET;
  if (offset.length !== 2 || offset.some((v) => !Number.isFinite(v))) die("--offset must be x,y");
  const models = db.query("SELECT id, key FROM furniture_models");
  const convert = (items, name) =>
    parseOrDie(
      z.array(PlacementSchema),
      items.filter((f) => f && typeof f === "object").map((f, i) => artifactItem(f, i, offset, models)),
      `${file} (${name})`,
    );
  const layouts = [
    { name: opts.name ?? "Zimmer 1 artifact", ownerId: null, placements: convert(code.items, "items"), closedDoors: closedFrom(code.s?.shut) },
  ];
  if (opts.mine && Array.isArray(code.mine)) {
    for (const m of code.mine) {
      if (!m || !Array.isArray(m.items)) continue;
      const name = String(m.name || "Imported layout").slice(0, 60);
      layouts.push({ name, ownerId: null, placements: convert(m.items, name), closedDoors: closedFrom(m.shut) });
    }
  } else if (Array.isArray(code.mine) && code.mine.length) {
    console.log(`  (the code has ${code.mine.length} saved layout(s) under "mine"; add --mine to import them too)`);
  }
  const unknownLib = (code.lib ?? []).filter((l) => l && !ARTIFACT_LIDS[l.lid]).map((l) => l.n);
  if (unknownLib.length) console.log(`  Not imported from the code's My furniture (add them with furniture:upsert): ${unknownLib.join(", ")}`);
  saveLayouts(db, room, layouts, opts.activate);
}

/* ---------------------------------------------------------------------------------------------------------------- */

function main() {
  let parsed;
  try {
    parsed = parseArgs({
      allowPositionals: true,
      options: {
        env: { type: "string" },
        "dry-run": { type: "boolean", default: false },
        out: { type: "string" },
        name: { type: "string" },
        mine: { type: "boolean", default: false },
        activate: { type: "boolean", default: false },
        offset: { type: "string" },
        "expect-version": { type: "string" },
        force: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    });
  } catch (e) {
    die(`${e.message}\n\n${USAGE}`);
  }
  const { values: o, positionals: [cmd, ...args] } = parsed;
  if (o.help || !cmd) {
    console.log(USAGE);
    return;
  }
  if (o["expect-version"] !== undefined && !/^\d+$/.test(o["expect-version"])) die("--expect-version must be a version number");
  if (!o.env) die(`--env dev|int|prod is required.\n\n${USAGE}`);
  const db = new Db(o.env, o["dry-run"]);
  const need = (n) => {
    if (args.length < n) die(`${cmd} needs ${n} argument(s).\n\n${USAGE}`);
  };
  switch (cmd) {
    case "rooms:list":
      return roomsList(db);
    case "floor:get":
      need(1);
      return floorGet(db, args[0], o.out);
    case "floor:put":
      need(1);
      return floorPut(db, args[0], {
        force: o.force,
        expectVersion: o["expect-version"] === undefined ? undefined : Number(o["expect-version"]),
      });
    case "furniture:upsert":
      need(1);
      return furnitureUpsert(db, args);
    case "layout:put":
      need(2);
      return layoutPut(db, args[0], args[1], o);
    case "layout:import":
      need(2);
      return layoutImport(db, args[0], args[1], o);
    default:
      die(`Unknown command "${cmd}".\n\n${USAGE}`);
  }
}

// Run as a script (not when a test imports the helpers above).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (e) {
    die(e instanceof Error ? e.message : String(e));
  }
}
