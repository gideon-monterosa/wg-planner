import type { Floor, FloorPlan } from "../shared/plan";
import { fail } from "./http";

/** How many plan versions are kept per floor. */
export const HISTORY_LIMIT = 50;

export interface FloorRow {
  id: number;
  name: string;
  sort: number;
  plan_json: string;
  version: number;
  updated_at: string;
  updated_by: number | null;
}

export const FLOOR_SELECT = "SELECT id, name, sort, plan_json, version, updated_at, updated_by FROM floors";

export const toFloor = (r: FloorRow): Floor => ({
  id: r.id,
  name: r.name,
  sort: r.sort,
  plan: JSON.parse(r.plan_json) as FloorPlan,
  version: r.version,
  updatedAt: r.updated_at,
  updatedBy: r.updated_by,
});

export async function getFloor(db: D1Database, id: number): Promise<Floor | null> {
  const row = await db.prepare(`${FLOOR_SELECT} WHERE id = ?`).bind(id).first<FloorRow>();
  return row ? toFloor(row) : null;
}

export async function requireFloor(db: D1Database, id: number): Promise<Floor> {
  const floor = await getFloor(db, id);
  if (!floor) fail(404, "not_found", "Floor not found");
  return floor;
}

export const planRoomIds = (plan: FloorPlan): number[] =>
  plan.rooms.map((r) => r.roomId).filter((id): id is number => id != null);

interface RoomFloorRow {
  id: number;
  name: string;
  floorId: number | null;
  floorName: string | null;
}

async function roomFloors(db: D1Database, ids: number[]): Promise<Map<number, RoomFloorRow>> {
  if (ids.length === 0) return new Map();
  const { results } = await db
    .prepare(
      `SELECT r.id, r.name, r.floor_id AS floorId, f.name AS floorName
       FROM rooms r LEFT JOIN floors f ON f.id = r.floor_id
       WHERE r.id IN (SELECT value FROM json_each(?))`,
    )
    .bind(JSON.stringify(ids))
    .all<RoomFloorRow>();
  return new Map(results.map((r) => [r.id, r]));
}

/**
 * Every app room the plan shows must exist and must not be on another floor (`floorId` is the floor being
 * written, or null for a new floor).
 */
export async function requireRooms(db: D1Database, ids: number[], floorId: number | null): Promise<void> {
  const found = await roomFloors(db, ids);
  const missing = ids.filter((id) => !found.has(id));
  if (missing.length > 0) fail(400, "invalid_room", `Unknown room id ${missing.join(", ")}`);
  for (const id of ids) {
    const r = found.get(id)!;
    if (r.floorId != null && r.floorId !== floorId) {
      fail(400, "room_on_other_floor", `${r.name} is already on ${r.floorName ?? `floor ${r.floorId}`}`, {
        roomId: id,
        floorId: r.floorId,
      });
    }
  }
}

/**
 * An old plan made fit for the floor as it is now: entries for rooms that were deleted or have since moved to
 * another floor become unlinked shapes (roomId null) that keep a label, instead of failing or stealing the room.
 * The label is the room's name if it still exists, else the label the current plan gives the same key, else the
 * entry's own label.
 */
export async function reconcileRooms(db: D1Database, plan: FloorPlan, floorId: number, current: FloorPlan): Promise<FloorPlan> {
  const found = await roomFloors(db, planRoomIds(plan));
  const currentByKey = new Map(current.rooms.map((r) => [r.key, r]));
  return {
    ...plan,
    rooms: plan.rooms.map((r) => {
      if (r.roomId == null) return r;
      const room = found.get(r.roomId);
      if (room && (room.floorId == null || room.floorId === floorId)) return r;
      const label = room?.name ?? currentByKey.get(r.key)?.label ?? r.label;
      return { ...r, roomId: null, ...(label ? { label } : {}) };
    }),
  };
}

/**
 * The statements that write `plan` as version `expected + 1` of the floor: the history row first (its UNIQUE
 * (floor_id, version) makes a concurrent save of the same version fail and roll the batch back), the floor row,
 * `rooms.floor_id` kept in sync with the plan, and the history pruned to the newest HISTORY_LIMIT versions.
 */
export function planWriteStatements(
  db: D1Database,
  floorId: number,
  plan: FloorPlan,
  expected: number,
  me: number,
): D1PreparedStatement[] {
  const json = JSON.stringify(plan);
  const idsJson = JSON.stringify(planRoomIds(plan));
  const next = expected + 1;
  return [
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
  ];
}

export const isUniqueViolation = (e: unknown): boolean => String(e).includes("UNIQUE");

/**
 * For a deleted room: every floor plan that shows it, rewritten with that entry unlinked (roomId null, labelled
 * with the room's name), as new-version statements. Run them in the same batch as the delete.
 */
export async function unlinkRoomStatements(db: D1Database, room: { id: number; name: string }, me: number): Promise<D1PreparedStatement[]> {
  const { results } = await db.prepare(`${FLOOR_SELECT} ORDER BY id`).all<FloorRow>();
  const stmts: D1PreparedStatement[] = [];
  for (const floor of results.map(toFloor)) {
    if (!floor.plan.rooms.some((r) => r.roomId === room.id)) continue;
    const plan: FloorPlan = {
      ...floor.plan,
      rooms: floor.plan.rooms.map((r) => (r.roomId === room.id ? { ...r, roomId: null, label: room.name } : r)),
    };
    stmts.push(...planWriteStatements(db, floor.id, plan, floor.version, me));
  }
  return stmts;
}
