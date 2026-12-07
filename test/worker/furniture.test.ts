import { beforeEach, describe, expect, it } from "vitest";
import { env } from "cloudflare:test";
import type { FurnitureModel } from "../../src/shared/plan";
import { api, resetDb } from "./helpers";

beforeEach(async () => {
  await resetDb();
  await api("/api/me"); // bootstrap Gideon
});

const sofa = { key: "teddy-sofa", kind: "sofa", style: "teddy", name: "Teddy sofa", w: 2.1, d: 0.95, h: 0.8, color: "#d8cfc0" };
const lamp = {
  key: "orb-lamp",
  kind: "parts",
  name: "Orb lamp",
  w: 0.3,
  d: 0.3,
  h: 0.5,
  color: "#ffffff",
  params: { parts: [{ shape: "sphere", at: [0, 0, 0.3], radius: 0.15 }] },
};

async function create(body: unknown): Promise<Response> {
  return api("/api/furniture", { method: "POST", body });
}

describe("furniture API", () => {
  it("creates, lists, updates and deletes a model", async () => {
    const res = await create(sofa);
    expect(res.status).toBe(201);
    const model = (await res.json()) as FurnitureModel;
    expect(model).toMatchObject({ ...sofa, params: {}, status: "considering", ownerPersonId: null, url: "", priceCents: null, itemId: null, notes: "" });
    expect(model.id).toBeTypeOf("number");

    const list = (await (await api("/api/furniture")).json()) as FurnitureModel[];
    expect(list).toEqual([model]);

    const me = (await (await api("/api/me")).json()) as { id: number };
    const patched = await api(`/api/furniture/${model.id}`, { method: "PATCH", body: { status: "own", ownerPersonId: me.id, priceCents: 49900 } });
    expect(patched.status).toBe(200);
    expect(await patched.json()).toMatchObject({ ...sofa, status: "own", ownerPersonId: me.id, priceCents: 49900 });

    const cleared = (await (await api(`/api/furniture/${model.id}`, { method: "PATCH", body: { style: null } })).json()) as FurnitureModel;
    expect(cleared.style).toBeUndefined();

    expect((await api(`/api/furniture/${model.id}`, { method: "DELETE" })).status).toBe(204);
    expect((await api(`/api/furniture/${model.id}`, { method: "DELETE" })).status).toBe(404);
    expect(await (await api("/api/furniture")).json()).toEqual([]);
  });

  it("rejects a duplicate key with 409 key_taken, on create and on rename", async () => {
    await create(sofa);
    const dup = await create({ ...sofa, name: "Other" });
    expect(dup.status).toBe(409);
    expect(await dup.json()).toMatchObject({ error: "key_taken" });

    const other = (await (await create(lamp)).json()) as FurnitureModel;
    const res = await api(`/api/furniture/${other.id}`, { method: "PATCH", body: { key: sofa.key } });
    expect(res.status).toBe(409);
  });

  it("validates parts models on create and keeps them valid on patch", async () => {
    expect((await create({ ...lamp, params: {} })).status).toBe(400);
    expect((await create({ ...lamp, params: { parts: [{ shape: "cone" }] } })).status).toBe(400);
    const res = await create(lamp);
    expect(res.status).toBe(201);
    const model = (await res.json()) as FurnitureModel;
    expect(model.params).toEqual({ parts: [{ shape: "sphere", at: [0, 0, 0.3], radius: 0.15 }] });

    // Unrelated fields can change; the merged model is re-validated, so breaking the parts fails.
    expect((await api(`/api/furniture/${model.id}`, { method: "PATCH", body: { name: "Big orb" } })).status).toBe(200);
    expect((await api(`/api/furniture/${model.id}`, { method: "PATCH", body: { params: { parts: [] } } })).status).toBe(400);
    // Turning a sofa into a parts piece needs parts.
    const s = (await (await create(sofa)).json()) as FurnitureModel;
    expect((await api(`/api/furniture/${s.id}`, { method: "PATCH", body: { kind: "parts" } })).status).toBe(400);
    expect((await api(`/api/furniture/${model.id}`, { method: "PATCH", body: { w: -1 } })).status).toBe(400);
  });

  it("rejects unknown people and items", async () => {
    expect((await create({ ...sofa, ownerPersonId: 999 })).status).toBe(400);
    const res = await create({ ...sofa, itemId: 999 });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "invalid_item" });

    await env.DB.prepare("INSERT INTO items (id, name, created_by) VALUES (1, 'Sofa', (SELECT MIN(id) FROM people))").run();
    expect((await create({ ...sofa, itemId: 1 })).status).toBe(201);
  });

  it("404s for missing models", async () => {
    expect((await api("/api/furniture/99", { method: "PATCH", body: { name: "x" } })).status).toBe(404);
    expect((await api("/api/furniture/x", { method: "DELETE" })).status).toBe(404);
  });
});
