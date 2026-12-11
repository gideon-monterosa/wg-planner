/**
 * Floor planner contract: the JSON the Worker stores, the web app renders and the agents (scripts/plan-data.mjs,
 * the add-furniture and edit-floorplan skills) write. Every length is in metres, every angle in radians unless the
 * name says otherwise.
 *
 * Coordinates: one system per floor, seen from above. x grows to the east, y grows to the south, z is height above
 * the finished floor. In three.js, plan (x, y) maps to world (x, z) and height to world y.
 */
import { z } from "zod";

const num = z.number().finite();
const len = num.min(0).max(100);
const coord = num.min(-50).max(100);
const height = num.min(0).max(20);
const id = z.string().trim().min(1).max(40).regex(/^[A-Za-z0-9_-]+$/, "Use letters, digits, - and _ only");
const name = z.string().trim().min(1).max(60);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Colour must be #rrggbb");

/** An axis-aligned rectangle `[x0, y0, x1, y1]` with x0 < x1 and y0 < y1. */
export const RectSchema = z
  .tuple([coord, coord, coord, coord])
  .refine((r) => r[2] > r[0] && r[3] > r[1], "A rectangle needs x0 < x1 and y0 < y1");
export type Rect = z.infer<typeof RectSchema>;

/**
 * The ceiling. `gable`: a roof whose ridge runs along x. The north slope rises from the north kneewall
 * (height `northKneewallH` at y = `northEaveY`), the south slope from the south kneewall, both at `pitchDeg`;
 * a flat ceiling at `flatH` caps both. Height at y: min(flatH, northKneewallH + tan(pitch)·(y − northEaveY),
 * southKneewallH + tan(pitch)·(southEaveY − y)).
 */
export const CeilingSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("gable"),
    pitchDeg: num.min(5).max(75),
    northEaveY: coord,
    northKneewallH: height,
    southEaveY: coord,
    southKneewallH: height,
    flatH: height,
  }),
  z.object({ type: z.literal("flat"), h: height }),
]);
export type Ceiling = z.infer<typeof CeilingSchema>;

/**
 * A door or window in a wall. `from` and `to` are absolute coordinates along the wall's long axis
 * (x for a wall running east-west, y for one running north-south).
 */
export const OpeningSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("door"),
    id,
    name: name.optional(),
    from: coord,
    to: coord,
    height: height.default(2.04),
    /** The hinge sits at `from` ("start") or at `to` ("end"). */
    hinge: z.enum(["start", "end"]),
    /** The leaf swings towards +y (east-west wall) or +x (north-south wall) when 1, the other way when -1. */
    swing: z.union([z.literal(1), z.literal(-1)]),
  }),
  z.object({
    kind: z.literal("window"),
    id,
    name: name.optional(),
    from: coord,
    to: coord,
    sill: height,
    top: height,
  }),
]);
export type Opening = z.infer<typeof OpeningSchema>;

/**
 * A wall as a rectangle seen from above; its long side is its direction. `gable` walls go up to the roof,
 * `interior` and `eave` walls up to the ceiling.
 */
export const WallSchema = z.object({
  id,
  rect: RectSchema,
  kind: z.enum(["interior", "gable", "eave"]).default("interior"),
  openings: z.array(OpeningSchema).default([]),
});
export type Wall = z.infer<typeof WallSchema>;

export const FIXTURE_KINDS = [
  "post", "beam", "counter", "radiator", "shelf", "chimney", "stairhole", "skylight", "light", "curtain", "railing", "other",
] as const;

/**
 * Fixed things that are not furniture. `rect` is the footprint, `z0`..`z1` the height range it occupies.
 * `solid`: furniture can't overlap it in that height range. `surface`: things can stand on its top (z1).
 * Skylights and lights sit on the ceiling and are never solid.
 */
export const FixtureSchema = z.object({
  id,
  kind: z.enum(FIXTURE_KINDS),
  name: name,
  rect: RectSchema,
  z0: height.default(0),
  z1: height,
  solid: z.boolean().default(true),
  surface: z.boolean().default(false),
  /** Key of the plan room it belongs to, if any (used for labels and the room view). */
  roomKey: id.optional(),
  /** Kind-specific extras, e.g. a curtain's `{ state: "closed" | "open", color }` or a sloped beam's profile. */
  params: z.record(z.string(), z.unknown()).default({}),
});
export type Fixture = z.infer<typeof FixtureSchema>;

export const FLOOR_FINISHES = ["parquet", "tile", "rough", "cement"] as const;

/** A room on the plan: the union of its rectangles (inner, finished-wall sizes). */
export const PlanRoomSchema = z.object({
  /** Stable key used by agents and fixtures, e.g. "z1". */
  key: id,
  /** The app room (`rooms.id`) it shows; null for spaces that aren't rooms in the list (stair landing…). */
  roomId: z.number().int().positive().nullable(),
  /** Label used when `roomId` is null. */
  label: name.optional(),
  finish: z.enum(FLOOR_FINISHES).default("parquet"),
  rects: z.array(RectSchema).min(1).max(20),
  /** Overrides the floor's ceiling for this room. */
  ceiling: CeilingSchema.optional(),
  /** Free text shown in the room facts, e.g. where the sizes come from. */
  note: z.string().max(2000).default(""),
});
export type PlanRoom = z.infer<typeof PlanRoomSchema>;

export const FloorPlanSchema = z
  .object({
    schema: z.literal(1),
    ceiling: CeilingSchema,
    rooms: z.array(PlanRoomSchema).max(60),
    walls: z.array(WallSchema).max(400),
    fixtures: z.array(FixtureSchema).max(400),
  })
  .superRefine((p, ctx) => {
    const dupes = (ids: string[], what: string) => {
      const seen = new Set<string>();
      for (const i of ids) {
        if (seen.has(i)) ctx.addIssue({ code: "custom", message: `Duplicate ${what} id "${i}"` });
        seen.add(i);
      }
    };
    dupes(p.rooms.map((r) => r.key), "room");
    dupes(p.walls.map((w) => w.id), "wall");
    dupes(p.fixtures.map((f) => f.id), "fixture");
    dupes(p.walls.flatMap((w) => w.openings.map((o) => o.id)), "opening");
    const roomIds = p.rooms.map((r) => r.roomId).filter((r): r is number => r != null);
    if (new Set(roomIds).size !== roomIds.length) ctx.addIssue({ code: "custom", message: "An app room appears twice on the plan" });
    const keys = new Set(p.rooms.map((r) => r.key));
    for (const f of p.fixtures) {
      if (f.roomKey && !keys.has(f.roomKey)) ctx.addIssue({ code: "custom", message: `Fixture "${f.id}" names unknown room "${f.roomKey}"` });
    }
  });
export type FloorPlan = z.infer<typeof FloorPlanSchema>;

/* ----------------------------------------------------------------------------------------------------------------
 * Furniture
 * -------------------------------------------------------------------------------------------------------------- */

/** Kinds with their own mesh builder and rules (ported from the Zimmer 1 artifact), plus `parts`. */
export const FURNITURE_KINDS = [
  "bed", "nightstand", "wardrobe", "rail", "dresser", "shelf", "box", "sofa", "beanbag", "pouf", "chair",
  "table", "rtable", "desk", "tv", "tvunit", "wtv", "ttv", "speaker", "lamp", "tlamp", "wlamp", "plant", "tplant",
  "tdecor", "mirror", "rug", "wrail", "wrail2", "crail", "wshelf", "wshelves", "wcab", "wart", "wmirror", "pipe",
  "parts",
] as const;
export type FurnitureKind = (typeof FURNITURE_KINDS)[number];

/** Pieces that stand on another piece or a surface fixture. */
export const ON_TOP_KINDS: readonly FurnitureKind[] = ["tlamp", "tplant", "tdecor", "speaker", "ttv"];
/** Pieces mounted on a wall at height `z`. */
export const WALL_KINDS: readonly FurnitureKind[] = ["wtv", "wshelf", "wshelves", "wcab", "wart", "wlamp", "wmirror", "wrail", "wrail2", "crail"];

/** Detailed looks for a kind: Teddy sofa (kind sofa), Pappbett (kind bed), Nessino (kind tlamp). */
export const FURNITURE_STYLES = ["teddy", "papp", "nessino"] as const;

/**
 * One primitive of a `parts` piece, in the piece's own coordinates: origin at the centre of its footprint on the
 * floor, u along the width (x), v along the depth (y, front = +v), z up. Sizes in metres.
 */
export const PartSchema = z.discriminatedUnion("shape", [
  z.object({ shape: z.literal("box"), at: z.tuple([num, num, num]), size: z.tuple([len, len, len]), color: color.optional(), radius: len.optional() }),
  z.object({ shape: z.literal("cylinder"), at: z.tuple([num, num, num]), radiusTop: len, radiusBottom: len, height: len, axis: z.enum(["u", "v", "z"]).default("z"), color: color.optional() }),
  z.object({ shape: z.literal("sphere"), at: z.tuple([num, num, num]), radius: len, scale: z.tuple([num, num, num]).optional(), color: color.optional() }),
  /** A profile `[[r, z], …]` turned around the vertical axis through `at`. */
  z.object({ shape: z.literal("lathe"), at: z.tuple([num, num, num]), profile: z.array(z.tuple([len, num])).min(2).max(64), color: color.optional() }),
]);
export type Part = z.infer<typeof PartSchema>;

export const PartsParamsSchema = z.object({ parts: z.array(PartSchema).min(1).max(80) });

const params = z.record(z.string(), z.unknown()).default({});

/** What a piece looks like and how big it is; shared by My-furniture models and placements. */
const lookFields = {
  kind: z.enum(FURNITURE_KINDS),
  style: z.enum(FURNITURE_STYLES).optional(),
  name: name,
  w: len.min(0.01),
  d: len.min(0.01),
  h: len.min(0.002),
  color: color,
  /**
   * Kind-specific settings: pipe `{mods: ("hang"|"double"|"shelf")[], mw}`, teddy `{cfg: "sofa"|"bed"|"pit"}`,
   * crail `{mA, mB: "auto"|"wall"|"side"|"foot"}`, rails `{clothes: false}`, tvunit `{sw}`, parts `{parts}`.
   */
  params,
};

function checkParts(v: { kind: string; params: Record<string, unknown> }, ctx: z.RefinementCtx) {
  if (v.kind !== "parts") return;
  const r = PartsParamsSchema.safeParse(v.params);
  if (!r.success) ctx.addIssue({ code: "custom", message: `parts: ${z.prettifyError(r.error)}` });
}

export const PlacementSchema = z
  .object({
    id,
    /** The My-furniture model it was placed from, if any. */
    modelId: z.number().int().positive().nullable().default(null),
    ...lookFields,
    x: coord,
    y: coord,
    rot: num,
    /** Height of the bottom edge for wall pieces; null = the kind's default. */
    z: height.nullable().default(null),
  })
  .superRefine(checkParts);
export type Placement = z.infer<typeof PlacementSchema>;

export const FurnitureModelInputSchema = z
  .object({
    /** Stable key so agents update instead of duplicating, e.g. "teddy-sofa". */
    key: id,
    ...lookFields,
    status: z.enum(["own", "considering"]).default("considering"),
    ownerPersonId: z.number().int().positive().nullable().default(null),
    url: z.union([z.literal(""), z.url({ protocol: /^https?$/ })]).default(""),
    priceCents: z.number().int().min(0).nullable().default(null),
    itemId: z.number().int().positive().nullable().default(null),
    notes: z.string().max(2000).default(""),
  })
  .superRefine(checkParts);
export type FurnitureModelInput = z.input<typeof FurnitureModelInputSchema>;

export interface FurnitureModel extends z.infer<typeof FurnitureModelInputSchema> {
  id: number;
  updatedAt: string;
}

/* ----------------------------------------------------------------------------------------------------------------
 * API shapes
 * -------------------------------------------------------------------------------------------------------------- */

export interface Floor {
  id: number;
  name: string;
  sort: number;
  plan: FloorPlan;
  version: number;
  updatedAt: string;
  updatedBy: number | null;
}

export interface FloorHistoryEntry {
  version: number;
  updatedBy: number | null;
  createdAt: string;
}

export interface Layout {
  id: number;
  roomId: number;
  name: string;
  ownerPersonId: number | null;
  isActive: boolean;
  placements: Placement[];
  /** Ids of doors marked "closed / not in use" (their swing doesn't count, furniture may stand in front). */
  closedDoors: string[];
  version: number;
  updatedAt: string;
  updatedBy: number | null;
}

export const LayoutSaveSchema = z.object({
  placements: z.array(PlacementSchema).max(300),
  closedDoors: z.array(id).max(50).default([]),
  version: z.number().int().min(0),
});

export const FloorSaveSchema = z.object({ plan: FloorPlanSchema, version: z.number().int().min(0) });
