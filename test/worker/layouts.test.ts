import { beforeEach, describe, expect, it } from "vitest";
import { env } from "cloudflare:test";
import type { Layout, Placement } from "../../src/shared/plan";
import { api, resetDb } from "./helpers";

let roomId: number;
let meId: number;

beforeEach(async () => {
  await resetDb();
  meId = ((await (await api("/api/me")).json()) as { id: number }).id;
  roomId = (await env.DB.prepare("SELECT id FROM rooms LIMIT 1").first<{ id: number }>())!.id;
});

const wardrobe: Placement = {
  id: "p1", modelId: null, kind: "wardrobe", name: "Pipe wardrobe", w: 1.6, d: 0.6, h: 2.7, color: "#333333",
  params: {}, x: 1, y: 2, rot: 0, z: null,
};

async function create(body: Record<string, unknown>, room = roomId): Promise<Layout> {
  const res = await api(`/api/rooms/${room}/layouts`, { method: "POST", body });
  expect(res.status).toBe(201);
  return (await res.json()) as Layout;
}
const list = async (room = roomId) => (await (await api(`/api/rooms/${room}/layouts`)).json()) as Layout[];
const activeCount = async () =>
  (await env.DB.prepare("SELECT COUNT(*) AS n FROM layouts WHERE room_id = ? AND is_active = 1").bind(roomId).first<{ n: number }>())!.n;

describe("layouts API", () => {
  it("creates the first layout as active and later ones inactive", async () => {
    const a = await create({ name: "Mine", placements: [wardrobe], closedDoors: ["d1"] });
    expect(a).toMatchObject({ roomId, name: "Mine", ownerPersonId: meId, isActive: true, version: 1, closedDoors: ["d1"], updatedBy: meId });
    expect(a.placements).toEqual([wardrobe]);
    const b = await create({ name: "Idea" });
    expect(b).toMatchObject({ isActive: false, placements: [], closedDoors: [] });
    expect((await list()).map((l) => l.id)).toEqual([a.id, b.id]);
  });

  it("copies placements and doors from another layout", async () => {
    const a = await create({ name: "Mine", placements: [wardrobe], closedDoors: ["d1"] });
    const copy = await create({ name: "Copy", copyFrom: a.id });
    expect(copy).toMatchObject({ placements: [wardrobe], closedDoors: ["d1"], isActive: false });
    const res = await api(`/api/rooms/${roomId}/layouts`, { method: "POST", body: { name: "x", copyFrom: 999 } });
    expect(res.status).toBe(400);
  });

  it("only copies a layout of the same room", async () => {
    const other = (await env.DB.prepare("INSERT INTO rooms (name, sort) VALUES ('Other', 9) RETURNING id").first<{ id: number }>())!.id;
    const foreign = await create({ name: "Theirs", placements: [wardrobe] }, other);
    const res = await api(`/api/rooms/${roomId}/layouts`, { method: "POST", body: { name: "x", copyFrom: foreign.id } });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "invalid_layout" });
    expect(await list()).toEqual([]);
  });

  it("ifNoneActive creates the first layout, or answers 409 layout_exists with the active one", async () => {
    const first = await create({ name: "My layout", placements: [wardrobe], ifNoneActive: true });
    expect(first.isActive).toBe(true);
    const res = await api(`/api/rooms/${roomId}/layouts`, { method: "POST", body: { name: "My layout", ifNoneActive: true } });
    expect(res.status).toBe(409);
    const body = (await res.json()) as { error: string; current: Layout };
    expect(body.error).toBe("layout_exists");
    expect(body.current).toEqual(first);
    expect(await list()).toHaveLength(1);
    // Without the flag a second (inactive) layout is still fine.
    expect((await create({ name: "Idea" })).isActive).toBe(false);
  });

  it("activating a layout deactivates the other one", async () => {
    const a = await create({ name: "A" });
    const b = await create({ name: "B" });
    const res = await api(`/api/layouts/${b.id}`, { method: "PATCH", body: { isActive: true, name: "B2" } });
    expect(await res.json()).toMatchObject({ id: b.id, name: "B2", isActive: true });
    const layouts = await list();
    expect(layouts.map((l) => [l.id, l.isActive])).toEqual([[b.id, true], [a.id, false]]);
    expect(await activeCount()).toBe(1);
    expect((await api(`/api/layouts/${a.id}`, { method: "PATCH", body: { isActive: false } })).status).toBe(400);
  });

  it("saves placements with a version check", async () => {
    const a = await create({ name: "A" });
    const res = await api(`/api/layouts/${a.id}/placements`, { method: "PUT", body: { placements: [wardrobe], closedDoors: ["d2"], version: 1 } });
    expect(res.status).toBe(200);
    const saved = (await res.json()) as Layout;
    expect(saved).toMatchObject({ version: 2, placements: [wardrobe], closedDoors: ["d2"] });

    const stale = await api(`/api/layouts/${a.id}/placements`, { method: "PUT", body: { placements: [], version: 1 } });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ error: "conflict", current: saved });
  });

  it("validates placements", async () => {
    const a = await create({ name: "A" });
    const put = (placements: unknown[]) => api(`/api/layouts/${a.id}/placements`, { method: "PUT", body: { placements, version: 1 } });
    expect((await put([{ ...wardrobe, w: -1 }])).status).toBe(400);
    expect((await put([{ ...wardrobe, kind: "parts" }])).status).toBe(400);
    expect((await put([{ ...wardrobe, kind: "parts", params: { parts: [{ shape: "box", at: [0, 0, 0], size: [1, 1, 1] }] } }])).status).toBe(200);
    expect((await api(`/api/rooms/${roomId}/layouts`, { method: "POST", body: { name: "x", placements: [{ id: "bad id" }] } })).status).toBe(400);
  });

  it("deleting the active layout activates the most recently updated remaining one", async () => {
    const a = await create({ name: "A" });
    const b = await create({ name: "B" });
    const c = await create({ name: "C" });
    await env.DB.batch([
      env.DB.prepare("UPDATE layouts SET updated_at = '2026-01-01 00:00:00' WHERE id = ?").bind(b.id),
      env.DB.prepare("UPDATE layouts SET updated_at = '2026-02-01 00:00:00' WHERE id = ?").bind(c.id),
    ]);
    expect((await api(`/api/layouts/${a.id}`, { method: "DELETE" })).status).toBe(204);
    expect((await list()).map((l) => [l.id, l.isActive])).toEqual([[c.id, true], [b.id, false]]);
    // Deleting an inactive one changes nothing else.
    expect((await api(`/api/layouts/${b.id}`, { method: "DELETE" })).status).toBe(204);
    expect((await list()).map((l) => [l.id, l.isActive])).toEqual([[c.id, true]]);
    expect((await api(`/api/layouts/${c.id}`, { method: "DELETE" })).status).toBe(204);
    expect(await list()).toEqual([]);
    // After all are gone, a new one is active again.
    expect((await create({ name: "D" })).isActive).toBe(true);
  });

  it("the database allows only one active layout per room", async () => {
    await create({ name: "A" });
    const b = await create({ name: "B" });
    await expect(env.DB.prepare("UPDATE layouts SET is_active = 1 WHERE id = ?").bind(b.id).run()).rejects.toThrow(/UNIQUE/);
  });

  it("404s for missing rooms and layouts", async () => {
    expect((await api("/api/rooms/999/layouts")).status).toBe(404);
    expect((await api("/api/rooms/999/layouts", { method: "POST", body: { name: "x" } })).status).toBe(404);
    expect((await api("/api/layouts/999", { method: "PATCH", body: { name: "x" } })).status).toBe(404);
    expect((await api("/api/layouts/999/placements", { method: "PUT", body: { placements: [], version: 1 } })).status).toBe(404);
    expect((await api("/api/layouts/999", { method: "DELETE" })).status).toBe(404);
  });

  it("deleting a room deletes its layouts", async () => {
    await create({ name: "A" });
    await api(`/api/rooms/${roomId}`, { method: "DELETE" });
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM layouts").first<{ n: number }>())!.n).toBe(0);
  });
});
