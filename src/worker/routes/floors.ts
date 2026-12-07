import { Hono } from "hono";
import { z } from "zod";
import { FloorPlanSchema, FloorSaveSchema, type Floor, type FloorHistoryEntry, type FloorPlan } from "../../shared/plan";
import type { AppEnv } from "../env";
import { fail } from "../http";
import { parseBody, pathId } from "../route-utils";

/** How many plan versions are kept per floor. */
export const HISTORY_LIMIT = 50;

const name = z.string().trim().min(1).max(60);

interface FloorRow {
  id: number;
  name: string;
  sort: number;
  plan_json: string;
  version: number;
  updated_at: string;
  updated_by: number | null;
}

const FLOOR_SELECT = "SELECT id, name, sort, plan_json, version, updated_at, updated_by FROM floors";

const toFloor = (r: FloorRow): Floor => ({
  id: r.id,
  name: r.name,
  sort: r.sort,
  plan: JSON.parse(r.plan_json) as FloorPlan,
  version: r.version,
  updatedAt: r.updated_at,
  updatedBy: r.updated_by,
});

async function getFloor(db: D1Database, id: number): Promise<Floor | null> {
  const row = await db.prepare(`${FLOOR_SELECT} WHERE id = ?`).bind(id).first<FloorRow>();
  return row ? toFloor(row) : null;
}

async function requireFloor(db: D1Database, id: number): Promise<Floor> {
  const floor = await getFloor(db, id);
  if (!floor) fail(404, "not_found", "Floor not found");
  return floor;
}

const planRoomIds = (plan: FloorPlan): number[] =>
  plan.rooms.map((r) => r.roomId).filter((id): id is number => id != null);

/** Every app room the plan shows must exist. */
async function requireRooms(db: D1Database, ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  const missing = await db
    .prepare("SELECT value AS id FROM json_each(?) WHERE value NOT IN (SELECT id FROM rooms)")
    .bind(JSON.stringify(ids))
    .all<{ id: number }>();
  if (missing.results.length > 0) {
    fail(400, "invalid_room", `Unknown room id ${missing.results.map((r) => r.id).join(", ")}`);
  }
}

/**
 * Writes `plan` as version `expected + 1` of the floor, in one batch: the history row first (its UNIQUE
 * (floor_id, version) makes a concurrent save of the same version fail and roll the batch back), the floor row,
 * `rooms.floor_id` kept in sync with the plan, and the history pruned to the newest HISTORY_LIMIT versions.
 */
async function savePlan(db: D1Database, floorId: number, plan: FloorPlan, expected: number, me: number): Promise<Floor> {
  const ids = planRoomIds(plan);
  await requireRooms(db, ids);
  const json = JSON.stringify(plan);
  const idsJson = JSON.stringify(ids);
  const next = expected + 1;
  try {
    await db.batch([
      db
        .prepare("INSERT INTO floor_plan_history (floor_id, version, plan_json, updated_by) VALUES (?, ?, ?, ?)")
        .bind(floorId, next, json, me),
      db
        .prepare(
          "UPDATE floors SET plan_json = ?, version = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ? AND version = ?",
        )
        .bind(json, next, me, floorId, expected),
      db
        .prepare("UPDATE rooms SET floor_id = NULL WHERE floor_id = ? AND id NOT IN (SELECT value FROM json_each(?))")
        .bind(floorId, idsJson),
      db.prepare("UPDATE rooms SET floor_id = ? WHERE id IN (SELECT value FROM json_each(?))").bind(floorId, idsJson),
      db
        .prepare(
          `DELETE FROM floor_plan_history WHERE floor_id = ? AND version NOT IN
             (SELECT version FROM floor_plan_history WHERE floor_id = ? ORDER BY version DESC LIMIT ?)`,
        )
        .bind(floorId, floorId, HISTORY_LIMIT),
    ]);
  } catch (e) {
    if (String(e).includes("UNIQUE")) await conflict(db, floorId);
    throw e;
  }
  const saved = await requireFloor(db, floorId);
  if (saved.version !== next) await conflict(db, floorId);
  return saved;
}

async function conflict(db: D1Database, floorId: number): Promise<never> {
  const current = await requireFloor(db, floorId);
  return fail(409, "conflict", "Someone else saved this floor in the meantime", { current });
}

function parseVersion(raw: string | undefined): number {
  if (!raw || !/^[1-9]\d{0,9}$/.test(raw)) fail(404, "not_found", "Version not found");
  return Number(raw);
}

const createBody = z.object({ name, plan: FloorPlanSchema });
const patchBody = z.object({ name: name.optional(), sort: z.number().int().min(-1_000_000).max(1_000_000).optional() });
const restoreBody = z.object({ version: z.number().int().positive() });

const floors = new Hono<AppEnv>();

floors.get("/floors", async (c) => {
  const { results } = await c.env.DB.prepare(`${FLOOR_SELECT} ORDER BY sort, id`).all<FloorRow>();
  return c.json(results.map(toFloor));
});

floors.post("/floors", async (c) => {
  const db = c.env.DB;
  const body = await parseBody(c, createBody);
  const ids = planRoomIds(body.plan);
  await requireRooms(db, ids);
  const me = c.var.me.id;
  // last_insert_rowid() is the new floor until the history insert; UPDATE doesn't change it.
  const res = await db.batch([
    db
      .prepare(
        `INSERT INTO floors (name, sort, plan_json, version, updated_by)
         VALUES (?, (SELECT COALESCE(MAX(sort), 0) + 1 FROM floors), ?, 1, ?)`,
      )
      .bind(body.name, JSON.stringify(body.plan), me),
    db
      .prepare("UPDATE rooms SET floor_id = last_insert_rowid() WHERE id IN (SELECT value FROM json_each(?))")
      .bind(JSON.stringify(ids)),
    db.prepare(
      `INSERT INTO floor_plan_history (floor_id, version, plan_json, updated_by)
       SELECT id, version, plan_json, updated_by FROM floors WHERE id = last_insert_rowid()`,
    ),
  ]);
  const floorId = res[0]!.meta.last_row_id;
  return c.json(await requireFloor(db, floorId), 201);
});

floors.patch("/floors/:id", async (c) => {
  const id = pathId(c, "Floor");
  const body = await parseBody(c, patchBody);
  const res = await c.env.DB.prepare("UPDATE floors SET name = COALESCE(?, name), sort = COALESCE(?, sort) WHERE id = ?")
    .bind(body.name ?? null, body.sort ?? null, id)
    .run();
  if (!res.meta.changes) fail(404, "not_found", "Floor not found");
  return c.json(await requireFloor(c.env.DB, id));
});

floors.put("/floors/:id/plan", async (c) => {
  const id = pathId(c, "Floor");
  const db = c.env.DB;
  const current = await requireFloor(db, id);
  const body = await parseBody(c, FloorSaveSchema);
  if (body.version !== current.version) fail(409, "conflict", "Someone else saved this floor in the meantime", { current });
  return c.json(await savePlan(db, id, body.plan, current.version, c.var.me.id));
});

floors.get("/floors/:id/history", async (c) => {
  const id = pathId(c, "Floor");
  await requireFloor(c.env.DB, id);
  const { results } = await c.env.DB.prepare(
    `SELECT version, updated_by AS updatedBy, created_at AS createdAt
     FROM floor_plan_history WHERE floor_id = ? ORDER BY version DESC`,
  )
    .bind(id)
    .all<FloorHistoryEntry>();
  return c.json(results);
});

async function historyPlan(db: D1Database, floorId: number, version: number): Promise<FloorPlan> {
  const row = await db
    .prepare("SELECT plan_json FROM floor_plan_history WHERE floor_id = ? AND version = ?")
    .bind(floorId, version)
    .first<{ plan_json: string }>();
  if (!row) fail(404, "not_found", "Version not found");
  return JSON.parse(row.plan_json) as FloorPlan;
}

floors.get("/floors/:id/history/:version", async (c) => {
  const id = pathId(c, "Floor");
  const version = parseVersion(c.req.param("version"));
  await requireFloor(c.env.DB, id);
  return c.json({ plan: await historyPlan(c.env.DB, id, version) });
});

/** Saves an earlier version's plan as a new version (no version check: restoring is a deliberate overwrite). */
floors.post("/floors/:id/restore", async (c) => {
  const id = pathId(c, "Floor");
  const db = c.env.DB;
  const current = await requireFloor(db, id);
  const body = await parseBody(c, restoreBody);
  const stored = await historyPlan(db, id, body.version);
  // Re-validate: the stored plan was valid when written, but the schema may have grown defaults since.
  const parsed = FloorPlanSchema.safeParse(stored);
  if (!parsed.success) fail(400, "invalid_plan", z.prettifyError(parsed.error));
  return c.json(await savePlan(db, id, parsed.data, current.version, c.var.me.id));
});

export default floors;
