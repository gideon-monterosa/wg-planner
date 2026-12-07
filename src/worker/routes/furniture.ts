import { Hono } from "hono";
import { z } from "zod";
import { FurnitureModelInputSchema, type FurnitureModel } from "../../shared/plan";
import type { AppEnv } from "../env";
import { fail } from "../http";
import { parseBody, pathId } from "../route-utils";

interface ModelRow {
  id: number;
  key: string;
  name: string;
  kind: FurnitureModel["kind"];
  style: NonNullable<FurnitureModel["style"]> | null;
  w: number;
  d: number;
  h: number;
  color: string;
  params_json: string;
  status: FurnitureModel["status"];
  owner_person_id: number | null;
  url: string;
  price_cents: number | null;
  item_id: number | null;
  notes: string;
  updated_at: string;
}

const MODEL_SELECT = `SELECT id, key, name, kind, style, w, d, h, color, params_json, status, owner_person_id, url,
  price_cents, item_id, notes, updated_at FROM furniture_models`;

function toModel(r: ModelRow): FurnitureModel {
  return {
    id: r.id,
    key: r.key,
    kind: r.kind,
    ...(r.style ? { style: r.style } : {}),
    name: r.name,
    w: r.w,
    d: r.d,
    h: r.h,
    color: r.color,
    params: JSON.parse(r.params_json) as Record<string, unknown>,
    status: r.status,
    ownerPersonId: r.owner_person_id,
    url: r.url,
    priceCents: r.price_cents,
    itemId: r.item_id,
    notes: r.notes,
    updatedAt: r.updated_at,
  };
}

type ModelInput = z.infer<typeof FurnitureModelInputSchema>;

async function getModel(db: D1Database, id: number): Promise<FurnitureModel | null> {
  const row = await db.prepare(`${MODEL_SELECT} WHERE id = ?`).bind(id).first<ModelRow>();
  return row ? toModel(row) : null;
}

async function requireRefs(db: D1Database, m: ModelInput): Promise<void> {
  if (m.ownerPersonId != null) {
    const row = await db.prepare("SELECT 1 AS ok FROM people WHERE id = ?").bind(m.ownerPersonId).first();
    if (!row) fail(400, "invalid_person", "Unknown person");
  }
  if (m.itemId != null) {
    const row = await db.prepare("SELECT 1 AS ok FROM items WHERE id = ?").bind(m.itemId).first();
    if (!row) fail(400, "invalid_item", "Unknown item");
  }
}

const isUnique = (e: unknown) => String(e).includes("UNIQUE");

const furniture = new Hono<AppEnv>();

furniture.get("/furniture", async (c) => {
  const { results } = await c.env.DB.prepare(`${MODEL_SELECT} ORDER BY name COLLATE NOCASE, id`).all<ModelRow>();
  return c.json(results.map(toModel));
});

furniture.post("/furniture", async (c) => {
  const db = c.env.DB;
  const m = await parseBody(c, FurnitureModelInputSchema);
  await requireRefs(db, m);
  let row: { id: number } | null;
  try {
    row = await db
      .prepare(
        `INSERT INTO furniture_models (key, name, kind, style, w, d, h, color, params_json, status, owner_person_id, url,
           price_cents, item_id, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      )
      .bind(
        m.key, m.name, m.kind, m.style ?? null, m.w, m.d, m.h, m.color, JSON.stringify(m.params), m.status,
        m.ownerPersonId, m.url, m.priceCents, m.itemId, m.notes,
      )
      .first<{ id: number }>();
  } catch (e) {
    if (isUnique(e)) fail(409, "key_taken", `A model with key "${m.key}" already exists`);
    throw e;
  }
  return c.json(await getModel(db, row!.id), 201);
});

/** Any subset of the model's fields; the merged result is validated as a whole (so `parts` stays valid). */
const patchBody = z.record(z.string(), z.unknown());

furniture.patch("/furniture/:id", async (c) => {
  const db = c.env.DB;
  const id = pathId(c, "Model");
  const patch = await parseBody(c, patchBody);
  const existing = await getModel(db, id);
  if (!existing) fail(404, "not_found", "Model not found");
  const { id: _id, updatedAt: _u, ...current } = existing;
  const merged: Record<string, unknown> = { ...current, ...patch };
  if (merged.style === null) delete merged.style; // null clears the style
  const result = FurnitureModelInputSchema.safeParse(merged);
  if (!result.success) fail(400, "invalid_body", z.prettifyError(result.error));
  const m = result.data;
  await requireRefs(db, m);
  try {
    await db
      .prepare(
        `UPDATE furniture_models SET key = ?, name = ?, kind = ?, style = ?, w = ?, d = ?, h = ?, color = ?, params_json = ?,
           status = ?, owner_person_id = ?, url = ?, price_cents = ?, item_id = ?, notes = ?, updated_at = datetime('now')
         WHERE id = ?`,
      )
      .bind(
        m.key, m.name, m.kind, m.style ?? null, m.w, m.d, m.h, m.color, JSON.stringify(m.params), m.status,
        m.ownerPersonId, m.url, m.priceCents, m.itemId, m.notes, id,
      )
      .run();
  } catch (e) {
    if (isUnique(e)) fail(409, "key_taken", `A model with key "${m.key}" already exists`);
    throw e;
  }
  return c.json(await getModel(db, id));
});

furniture.delete("/furniture/:id", async (c) => {
  const id = pathId(c, "Model");
  const res = await c.env.DB.prepare("DELETE FROM furniture_models WHERE id = ?").bind(id).run();
  if (!res.meta.changes) fail(404, "not_found", "Model not found");
  return c.body(null, 204);
});

export default furniture;
