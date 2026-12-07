import { beforeEach, describe, expect, it } from "vitest";
import { env } from "cloudflare:test";
import type { Floor, FloorHistoryEntry, FloorPlan } from "../../src/shared/plan";
import type { Room } from "../../src/shared/types";
import { api, resetDb } from "./helpers";

beforeEach(resetDb);

const ceiling = { type: "flat", h: 2.5 } as const;

function plan(roomIds: (number | null)[] = [], extra: Partial<FloorPlan> = {}): FloorPlan {
  return {
    schema: 1,
    ceiling,
    rooms: roomIds.map((roomId, i) => ({
      key: `r${i}`,
      roomId,
      finish: "parquet",
      rects: [[i * 4, 0, i * 4 + 3, 3]],
      note: "",
    })),
    walls: [],
    fixtures: [],
    ...extra,
  } as FloorPlan;
}

async function seedRooms(): Promise<Room[]> {
  await api("/api/me"); // bootstrap Gideon + own room
  await env.DB.prepare("DELETE FROM rooms").run();
  await env.DB.batch(
    ["Kitchen", "Bath", "Hall"].map((n, i) => env.DB.prepare("INSERT INTO rooms (name, sort) VALUES (?, ?)").bind(n, i + 1)),
  );
  return (await (await api("/api/rooms")).json()) as Room[];
}

async function createFloor(p: FloorPlan, name = "1st floor"): Promise<Floor> {
  const res = await api("/api/floors", { method: "POST", body: { name, plan: p } });
  expect(res.status).toBe(201);
  return (await res.json()) as Floor;
}

const save = (id: number, p: FloorPlan, version: number) => api(`/api/floors/${id}/plan`, { method: "PUT", body: { plan: p, version } });
const roomsById = async () => new Map(((await (await api("/api/rooms")).json()) as Room[]).map((r) => [r.id, r]));

describe("floors API", () => {
  it("creates a floor at version 1 with a history row and lists it", async () => {
    const [kitchen] = await seedRooms();
    const floor = await createFloor(plan([kitchen.id, null]));
    expect(floor).toMatchObject({ name: "1st floor", sort: 1, version: 1 });
    expect(floor.updatedBy).toBeTypeOf("number");
    expect(floor.plan.rooms[0].roomId).toBe(kitchen.id);
    const list = (await (await api("/api/floors")).json()) as Floor[];
    expect(list).toEqual([floor]);
    const history = (await (await api(`/api/floors/${floor.id}/history`)).json()) as FloorHistoryEntry[];
    expect(history.map((h) => h.version)).toEqual([1]);
    expect((await roomsById()).get(kitchen.id)!.floorId).toBe(floor.id);
  });

  it("fills schema defaults on save", async () => {
    await seedRooms();
    const raw = { schema: 1, ceiling, rooms: [{ key: "a", roomId: null, label: "Landing", rects: [[0, 0, 1, 1]] }], walls: [], fixtures: [] };
    const res = await api("/api/floors", { method: "POST", body: { name: "F", plan: raw } });
    const floor = (await res.json()) as Floor;
    expect(floor.plan.rooms[0]).toMatchObject({ finish: "parquet", note: "" });
  });

  it("rejects an invalid plan and unknown rooms with 400", async () => {
    await seedRooms();
    const bad = plan([null]);
    bad.rooms[0].rects = [[3, 0, 1, 1]];
    expect((await api("/api/floors", { method: "POST", body: { name: "F", plan: bad } })).status).toBe(400);
    const dupe = plan([null, null]);
    dupe.rooms[1].key = dupe.rooms[0].key;
    expect((await api("/api/floors", { method: "POST", body: { name: "F", plan: dupe } })).status).toBe(400);
    const unknown = await api("/api/floors", { method: "POST", body: { name: "F", plan: plan([999]) } });
    expect(unknown.status).toBe(400);
    expect(await unknown.json()).toMatchObject({ error: "invalid_room" });

    const floor = await createFloor(plan());
    expect((await save(floor.id, bad, 1)).status).toBe(400);
    const res = await save(floor.id, plan([999]), 1);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "invalid_room" });
    expect(((await (await api("/api/floors")).json()) as Floor[])[0].version).toBe(1);
  });

  it("saves a new version and answers 409 with the current floor on a stale version", async () => {
    const [kitchen, bath] = await seedRooms();
    const floor = await createFloor(plan([kitchen.id]));
    const res = await save(floor.id, plan([kitchen.id, bath.id]), 1);
    expect(res.status).toBe(200);
    const saved = (await res.json()) as Floor;
    expect(saved.version).toBe(2);
    expect(saved.plan.rooms).toHaveLength(2);

    const stale = await save(floor.id, plan([]), 1);
    expect(stale.status).toBe(409);
    const body = (await stale.json()) as { error: string; current: Floor };
    expect(body.error).toBe("conflict");
    expect(body.current).toEqual(saved);
    expect((await save(floor.id, plan([]), 7)).status).toBe(409);
  });

  it("keeps rooms.floor_id in sync with the plan", async () => {
    const [kitchen, bath, hall] = await seedRooms();
    const floor = await createFloor(plan([kitchen.id, bath.id]));
    let rooms = await roomsById();
    expect([rooms.get(kitchen.id)!.floorId, rooms.get(bath.id)!.floorId, rooms.get(hall.id)!.floorId]).toEqual([floor.id, floor.id, null]);

    await save(floor.id, plan([bath.id, hall.id]), 1);
    rooms = await roomsById();
    expect([rooms.get(kitchen.id)!.floorId, rooms.get(bath.id)!.floorId, rooms.get(hall.id)!.floorId]).toEqual([null, floor.id, floor.id]);

    // A room on another floor is left alone when this floor drops its own rooms.
    const other = await createFloor(plan([kitchen.id]), "Ground floor");
    await save(floor.id, plan([]), 2);
    rooms = await roomsById();
    expect([rooms.get(kitchen.id)!.floorId, rooms.get(bath.id)!.floorId, rooms.get(hall.id)!.floorId]).toEqual([other.id, null, null]);
  });

  it("room rename and owner still work and keep floorId", async () => {
    const [kitchen] = await seedRooms();
    const floor = await createFloor(plan([kitchen.id]));
    const res = await api(`/api/rooms/${kitchen.id}`, { method: "PATCH", body: { name: "Küche" } });
    expect(await res.json()).toMatchObject({ name: "Küche", floorId: floor.id });
  });

  it("prunes history to the newest 50 versions", async () => {
    await seedRooms();
    const floor = await createFloor(plan());
    for (let v = 1; v <= 54; v++) expect((await save(floor.id, plan(), v)).status).toBe(200);
    const history = (await (await api(`/api/floors/${floor.id}/history`)).json()) as FloorHistoryEntry[];
    expect(history).toHaveLength(50);
    expect(history[0].version).toBe(55);
    expect(history.at(-1)!.version).toBe(6);
    expect((await api(`/api/floors/${floor.id}/history/5`)).status).toBe(404);
  });

  it("returns an old version and restores it as a new version", async () => {
    const [kitchen, bath] = await seedRooms();
    const floor = await createFloor(plan([kitchen.id]));
    await save(floor.id, plan([bath.id]), 1);

    const old = (await (await api(`/api/floors/${floor.id}/history/1`)).json()) as { plan: FloorPlan };
    expect(old.plan.rooms[0].roomId).toBe(kitchen.id);

    const res = await api(`/api/floors/${floor.id}/restore`, { method: "POST", body: { version: 1 } });
    expect(res.status).toBe(200);
    const restored = (await res.json()) as Floor;
    expect(restored.version).toBe(3);
    expect(restored.plan).toEqual(floor.plan);
    const rooms = await roomsById();
    expect([rooms.get(kitchen.id)!.floorId, rooms.get(bath.id)!.floorId]).toEqual([floor.id, null]);
    const history = (await (await api(`/api/floors/${floor.id}/history`)).json()) as FloorHistoryEntry[];
    expect(history.map((h) => h.version)).toEqual([3, 2, 1]);

    expect((await api(`/api/floors/${floor.id}/restore`, { method: "POST", body: { version: 42 } })).status).toBe(404);
  });

  it("deleting a room unlinks it from every floor plan as a new version, labelled with its name", async () => {
    const [kitchen, bath] = await seedRooms();
    const floor = await createFloor(plan([kitchen.id, bath.id]));
    expect((await api(`/api/rooms/${kitchen.id}`, { method: "DELETE" })).status).toBe(204);

    const [after] = (await (await api("/api/floors")).json()) as Floor[];
    expect(after.version).toBe(2);
    expect(after.plan.rooms[0]).toMatchObject({ key: "r0", roomId: null, label: "Kitchen" });
    expect(after.plan.rooms[1].roomId).toBe(bath.id);
    const history = (await (await api(`/api/floors/${floor.id}/history`)).json()) as FloorHistoryEntry[];
    expect(history.map((h) => h.version)).toEqual([2, 1]);

    // The floor stays saveable, and restoring the version from before the delete unlinks the gone room again.
    expect((await save(floor.id, after.plan, 2)).status).toBe(200);
    const res = await api(`/api/floors/${floor.id}/restore`, { method: "POST", body: { version: 1 } });
    expect(res.status).toBe(200);
    const restored = (await res.json()) as Floor;
    expect(restored.plan.rooms[0]).toMatchObject({ roomId: null, label: "Kitchen" });
    expect(restored.plan.rooms[1].roomId).toBe(bath.id);
  });

  it("deleting a room that is on no floor leaves floors alone", async () => {
    const [kitchen, bath] = await seedRooms();
    await createFloor(plan([kitchen.id]));
    expect((await api(`/api/rooms/${bath.id}`, { method: "DELETE" })).status).toBe(204);
    const [after] = (await (await api("/api/floors")).json()) as Floor[];
    expect(after.version).toBe(1);
  });

  it("rejects a room that is already on another floor", async () => {
    const [kitchen, bath] = await seedRooms();
    const first = await createFloor(plan([kitchen.id]));
    const created = await api("/api/floors", { method: "POST", body: { name: "Ground floor", plan: plan([kitchen.id]) } });
    expect(created.status).toBe(400);
    expect(await created.json()).toMatchObject({ error: "room_on_other_floor", message: expect.stringContaining("1st floor") });

    const second = await createFloor(plan([bath.id]), "Ground floor");
    const res = await save(second.id, plan([bath.id, kitchen.id]), 1);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "room_on_other_floor", floorId: first.id });
    // Saving the room's own floor is fine.
    expect((await save(first.id, plan([kitchen.id]), 1)).status).toBe(200);
  });

  it("restoring an old version doesn't steal a room that moved to another floor", async () => {
    const [kitchen, bath] = await seedRooms();
    const floor = await createFloor(plan([kitchen.id, bath.id]));
    await save(floor.id, plan([null, bath.id]), 1);
    const other = await createFloor(plan([kitchen.id]), "Ground floor");

    const res = await api(`/api/floors/${floor.id}/restore`, { method: "POST", body: { version: 1 } });
    expect(res.status).toBe(200);
    const restored = (await res.json()) as Floor;
    expect(restored.plan.rooms[0]).toMatchObject({ roomId: null, label: "Kitchen" });
    expect(restored.plan.rooms[1].roomId).toBe(bath.id);
    expect((await roomsById()).get(kitchen.id)!.floorId).toBe(other.id);
  });

  it("renames and reorders a floor", async () => {
    await seedRooms();
    const floor = await createFloor(plan());
    const res = await api(`/api/floors/${floor.id}`, { method: "PATCH", body: { name: "Obergeschoss", sort: 5 } });
    expect(await res.json()).toMatchObject({ name: "Obergeschoss", sort: 5, version: 1 });
  });

  it("404s for missing floors and bad ids", async () => {
    await seedRooms();
    expect((await save(99, plan(), 1)).status).toBe(404);
    expect((await api("/api/floors/abc/history")).status).toBe(404);
    expect((await api("/api/floors/99", { method: "PATCH", body: { name: "x" } })).status).toBe(404);
    expect((await api("/api/floors/99/history/1")).status).toBe(404);
  });
});
