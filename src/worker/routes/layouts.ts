import { Hono } from "hono";
import { z } from "zod";
import { LayoutSaveSchema, type Layout, type Placement } from "../../shared/plan";
import type { AppEnv } from "../env";
import { fail } from "../http";
import { parseBody, pathId } from "../route-utils";

interface LayoutRow {
  id: number;
  room_id: number;
  name: string;
  owner_person_id: number | null;
  is_active: number;
  placements_json: string;
  closed_doors_json: string;
  version: number;
  updated_at: string;
  updated_by: number | null;
}

const LAYOUT_SELECT = `SELECT id, room_id, name, owner_person_id, is_active, placements_json, closed_doors_json, version,
  updated_at, updated_by FROM layouts`;

const toLayout = (r: LayoutRow): Layout => ({
  id: r.id,
  roomId: r.room_id,
  name: r.name,
  ownerPersonId: r.owner_person_id,
  isActive: r.is_active === 1,
  placements: JSON.parse(r.placements_json) as Placement[],
  closedDoors: JSON.parse(r.closed_doors_json) as string[],
  version: r.version,
  updatedAt: r.updated_at,
  updatedBy: r.updated_by,
});

async function getLayout(db: D1Database, id: number): Promise<Layout | null> {
  const row = await db.prepare(`${LAYOUT_SELECT} WHERE id = ?`).bind(id).first<LayoutRow>();
  return row ? toLayout(row) : null;
}

async function requireLayout(db: D1Database, id: number): Promise<Layout> {
  const layout = await getLayout(db, id);
  if (!layout) fail(404, "not_found", "Layout not found");
  return layout;
}

const name = z.string().trim().min(1).max(60);
const { placements, closedDoors } = LayoutSaveSchema.shape;

const createBody = z.object({
  name,
  /** Copies placements and closed doors from this layout (unless given explicitly). */
  copyFrom: z.number().int().positive().optional(),
  placements: placements.optional(),
  closedDoors: closedDoors.unwrap().optional(),
  /** Creating the room's first layout: 409 `layout_exists` with the active layout if there already is one. */
  ifNoneActive: z.boolean().optional(),
});
const patchBody = z.object({ name: name.optional(), isActive: z.literal(true).optional() });

const layouts = new Hono<AppEnv>();

layouts.get("/rooms/:id/layouts", async (c) => {
  const roomId = pathId(c, "Room");
  const room = await c.env.DB.prepare("SELECT 1 AS ok FROM rooms WHERE id = ?").bind(roomId).first();
  if (!room) fail(404, "not_found", "Room not found");
  const { results } = await c.env.DB.prepare(
    `${LAYOUT_SELECT} WHERE room_id = ? ORDER BY is_active DESC, updated_at DESC, id DESC`,
  )
    .bind(roomId)
    .all<LayoutRow>();
  return c.json(results.map(toLayout));
});

layouts.post("/rooms/:id/layouts", async (c) => {
  const db = c.env.DB;
  const roomId = pathId(c, "Room");
  const room = await db.prepare("SELECT 1 AS ok FROM rooms WHERE id = ?").bind(roomId).first();
  if (!room) fail(404, "not_found", "Room not found");
  const body = await parseBody(c, createBody);
  let source: Layout | null = null;
  if (body.copyFrom !== undefined) {
    source = await getLayout(db, body.copyFrom);
    if (!source) fail(400, "invalid_layout", "The layout to copy doesn't exist");
    if (source.roomId !== roomId) fail(400, "invalid_layout", "The layout to copy belongs to another room");
  }
  const me = c.var.me.id;
  // The room's first layout (or the first after all were deleted) becomes active. With ifNoneActive the insert
  // only happens if there is no active layout (checked in the same statement), else 409 with the active one.
  const row = await db
    .prepare(
      `INSERT INTO layouts (room_id, name, owner_person_id, is_active, placements_json, closed_doors_json, updated_by)
       SELECT ?, ?, ?, NOT EXISTS (SELECT 1 FROM layouts WHERE room_id = ? AND is_active = 1), ?, ?, ?
       WHERE ? = 0 OR NOT EXISTS (SELECT 1 FROM layouts WHERE room_id = ? AND is_active = 1)
       RETURNING id`,
    )
    .bind(
      roomId,
      body.name,
      me,
      roomId,
      JSON.stringify(body.placements ?? source?.placements ?? []),
      JSON.stringify(body.closedDoors ?? source?.closedDoors ?? []),
      me,
      body.ifNoneActive ? 1 : 0,
      roomId,
    )
    .first<{ id: number }>();
  if (!row) {
    const current = await db
      .prepare(`${LAYOUT_SELECT} WHERE room_id = ? AND is_active = 1`)
      .bind(roomId)
      .first<LayoutRow>();
    fail(409, "layout_exists", "The room already has an active layout", { current: current ? toLayout(current) : null });
  }
  return c.json(await requireLayout(db, row.id), 201);
});

layouts.patch("/layouts/:id", async (c) => {
  const db = c.env.DB;
  const id = pathId(c, "Layout");
  const body = await parseBody(c, patchBody);
  const layout = await requireLayout(db, id);
  const stmts: D1PreparedStatement[] = [];
  if (body.isActive) {
    // Deactivate the other one first: the partial unique index allows one active layout per room.
    stmts.push(
      db.prepare("UPDATE layouts SET is_active = 0 WHERE room_id = ? AND id <> ?").bind(layout.roomId, id),
      db.prepare("UPDATE layouts SET is_active = 1 WHERE id = ?").bind(id),
    );
  }
  if (body.name !== undefined) {
    stmts.push(db.prepare("UPDATE layouts SET name = ?, updated_at = datetime('now') WHERE id = ?").bind(body.name, id));
  }
  if (stmts.length > 0) await db.batch(stmts);
  return c.json(await requireLayout(db, id));
});

layouts.put("/layouts/:id/placements", async (c) => {
  const db = c.env.DB;
  const id = pathId(c, "Layout");
  await requireLayout(db, id);
  const body = await parseBody(c, LayoutSaveSchema);
  const res = await db
    .prepare(
      `UPDATE layouts SET placements_json = ?, closed_doors_json = ?, version = version + 1, updated_by = ?,
         updated_at = datetime('now')
       WHERE id = ? AND version = ?`,
    )
    .bind(JSON.stringify(body.placements), JSON.stringify(body.closedDoors), c.var.me.id, id, body.version)
    .run();
  const current = await requireLayout(db, id);
  if (!res.meta.changes) fail(409, "conflict", "Someone else saved this layout in the meantime", { current });
  return c.json(current);
});

layouts.delete("/layouts/:id", async (c) => {
  const db = c.env.DB;
  const id = pathId(c, "Layout");
  const layout = await requireLayout(db, id);
  // If the active layout goes, the most recently updated remaining one takes over.
  await db.batch([
    db.prepare("DELETE FROM layouts WHERE id = ?").bind(id),
    db
      .prepare(
        `UPDATE layouts SET is_active = 1
         WHERE id = (SELECT id FROM layouts WHERE room_id = ? ORDER BY updated_at DESC, id DESC LIMIT 1)
           AND NOT EXISTS (SELECT 1 FROM layouts WHERE room_id = ? AND is_active = 1)`,
      )
      .bind(layout.roomId, layout.roomId),
  ]);
  return c.body(null, 204);
});

export default layouts;
