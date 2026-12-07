/**
 * Floor planner geometry: pure functions, no DOM, no three.js. Ported from the "Zimmer 1 planner" artifact
 * (room model, free floor, door swings, checks, clearances, on-top pieces, rails, auto-placement) and generalised
 * to any room of a FloorPlan (src/shared/plan.ts). Plan coordinates: x east, y south, z up, metres.
 *
 * Usage: build a RoomContext once per (plan, roomKey, closedDoors), then call the checks with the layout's
 * placements. Placements are compared by id; nothing is mutated (moves return copies).
 *
 *   const ctx = buildRoomContext(plan, "z1", layout.closedDoors);
 *   const r = check(ctx, layout.placements, piece);        // { wall, tall, ceil, doors, overlap, float, clothes, ends, bad, mid }
 *   const g = gaps(ctx, layout.placements, piece);         // { W, E, N, S: { x, y, dist } } clearance lines
 *   const moveRiders = carry(ctx, layout.placements, piece); // before a move…
 *   const next = moveRiders(snapToWalls(ctx, layout.placements, { ...piece, x, y })); // …after it
 *
 * Ceiling (ceiling.ts)
 * - ceilingAt(ceiling, x, y), roomCeiling(plan, key), yAtHeight(ceiling, h) → {north, south},
 *   flatCeilingStart(ceiling), headroomLines(ceiling, [1.8, 2.0, 2.2], y0, y1).
 * Room (room.ts)
 * - roomRects / roomBounds / roomArea (union of rects) / netFloorArea (minus counter, chimney, stair hole)
 *   / areaWithHeadroom(plan, key, minH).
 * - buildRoomContext(plan, key, closedDoors) → RoomContext {rects, bounds, walls, doors: DoorSwing[], fixtures…}.
 * - isOnFloor, isWall (not on this room's floor), isFree (on floor, not in a low solid fixture),
 *   fixtureAt(ctx, x, y, lo, hi), inDoorSwing(ctx, x, y) → open DoorSwing[], ceilingIn(ctx, x, y), doorSwing().
 * Placements (placement.ts)
 * - localToPlan / planToLocal (u along width, v along depth, +v = front; rot 0 faces south), footprintSamples(p, 0.04),
 *   inPlacement(p, x, y) (5 mm inset), aabb(p), isFloorPiece / isOnTop / isWallKind / isRail.
 * - surfaceAt(ctx, placements, p) / surfaceAtPoint(…, x, y) → {z, name, base, fixtureId},
 *   placementZ0 (= baseZ): wall kinds p.z ?? WALL_Z_DEFAULT, on-top kinds the surface under them, else 0.
 * - carry(ctx, placements, p) → (moved) => placements with p replaced and the things on top of it moved along.
 * Checks (check.ts)
 * - check(ctx, placements, p, {step}) → CheckResult; railEnds(ctx, placements, crail) → RailEnd[];
 *   gaps(ctx, placements, p) → {W, E, N, S}; snapToWalls(ctx, placements, p) (under 7 cm).
 * Auto-placement (autoplace.ts)
 * - findFreeSpot, findWallSpot (→ moved copy), findTop (→ moved copy or null), roomFocus(ctx).
 *
 * Fixtures replace the artifact's hard-coded post, counter, radiator, corner shelf, beam shelf and curtain:
 * solid fixtures block in their z range (those starting below 0.5 m block the floor outright, curtains only
 * block wall pieces and rails), `surface` fixtures carry on-top pieces at z1, skylights and lights never block.
 * Doors come from wall openings: hinge on the wall face the leaf opens to, leaf width = opening − 2 cm.
 */
export * from "./geometry/ceiling.ts";
export * from "./geometry/rect.ts";
export * from "./geometry/room.ts";
export * from "./geometry/placement.ts";
export * from "./geometry/check.ts";
export * from "./geometry/autoplace.ts";
