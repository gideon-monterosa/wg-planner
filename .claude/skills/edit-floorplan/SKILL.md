---
name: edit-floorplan
description: Change the WG Planner's floor plan (rooms, walls, doors, windows, fixtures like posts/beams/radiators/skylights, or the ceiling) from a description, photo or plan ("the post is 1.70 m from the kneewall", "the bath was renovated, here's a photo", "add the ground floor from this plan"). Reads the floor with scripts/plan-data.mjs, edits the JSON, dry-runs, and saves a new version to the live (prod) database after the user's yes.
---

# Edit the floor plan

A floor is one JSON plan (`FloorPlanSchema` in `src/shared/plan.ts`), stored with a version history. The repo keeps
a **seed file** per floor in `data/plan/` (the 1st floor is `data/plan/floor-1.json`) that mirrors prod. All reads
and writes go through `scripts/plan-data.mjs` (see `docs/plan-data.md`). The user's live app is **prod**; `int` is
for testing, `dev` is the local database (`mise run db:migrate` first). Never write to prod without the user's yes.

## 1. Get the current plan

```sh
S=<scratch dir>   # e.g. $TMPDIR or the session scratchpad
node scripts/plan-data.mjs rooms:list --env prod                                   # floors, rooms, people
node scripts/plan-data.mjs floor:get "1st floor" --env prod --out $S/floor.prod.json
node scripts/plan-data.mjs floor:put data/plan/floor-1.json --env prod --dry-run   # does the seed mirror prod?
```

- If the dry run says **"Nothing changed in the plan"**, the seed file is up to date: make your edit in
  **`data/plan/floor-1.json`** (it keeps the hand-written notes and layout).
- If it lists changes, or stops with **"floor changed since you read it: vN → vM"**, someone edited the plan in
  the app since the seed was written. Work on `$S/floor.prod.json` instead, and after saving refresh the seed from
  prod (step 4).

Before editing, copy the file you will edit (`cp <file> $S/before.json`) so you can diff it afterwards.

**Keep the `"version"` field.** `floor:get` writes the floor's version into the file, and `floor:put` only saves if
the floor is still at that version, so an edit made in the app between your read and your save is never silently
overwritten. A file without `version` still saves, with a warning; `--expect-version N` overrides the file's
version, `--force` skips the check (only when the user agrees to overwrite their edit).

## 2. Edit the JSON

### Coordinates and units

- **Metres** everywhere (a plan's "170" is cm → `1.70`). One coordinate system per floor, seen from above:
  **x grows to the east, y grows to the south**, z is height above the finished floor.
- A **rect** is `[x0, y0, x1, y1]` with `x0 < x1` and `y0 < y1` (west, north, east, south edges).
- Keep floors aligned: a new floor uses the same origin as the 1st floor, so the gable walls (x ≈ 1.20 and 16.20)
  line up.

### Rooms (`rooms[]`)

- `key`: stable short id (`z1`, `bad`) that fixtures refer to in `roomKey`. **Don't rename keys.**
- `rects`: the room is the union of its rectangles, at **inner, finished-wall** sizes. Rectangles of one room may
  touch; rectangles of different rooms must not overlap. Walls sit in the gaps between rooms.
- `roomName`: the app room it shows, matched by name in the target database (so a file works in any environment).
  A missing name **creates** that app room (shared, or owned by `ownerEmail` if given). `roomName: null` = a space
  that isn't an app room (stair landing…), then give a `label`. `floor:get` writes both `roomName` and `roomId`;
  the name wins. Existing app rooms are never renamed, re-owned or deleted from here; renames go through the app.
- `finish`: `parquet` | `tile` | `rough` | `cement`. `ceiling`: optional per-room override (same shape as below).
- `note`: say where the sizes come from (plan, photo, measured, ± how much). Update it when you change sizes.

### Walls (`walls[]`)

- A wall is a `rect` seen from above; its **long side is its direction**. East-west wall: wide in x, thin in y.
  North-south wall: thin in x, long in y. Thicknesses here: 0.12 m interior, 0.24–0.27 m outer.
- `kind`: `interior` (up to the ceiling), `eave` (the low kneewalls along the roof sides, north/south),
  `gable` (the end walls west/east, up to the roof).
- `openings[]` belong to their wall. `from`/`to` are **absolute** coordinates along the wall's long axis
  (x for an east-west wall, y for a north-south wall), `from < to`, and both must lie within the wall's rect along
  that axis.
  - Door: `{ "kind": "door", "id", "name", "from", "to", "height": 2.04, "hinge": "start"|"end", "swing": 1|-1 }`.
    `hinge: "start"` = hinge at `from` (the west or north end), `"end"` = at `to`. `swing: 1` = the leaf opens
    towards +y (south) for an east-west wall or +x (east) for a north-south wall; `-1` the other way. Example:
    `z1-door-w` sits in an east-west wall with Zimmer 1 to the north, so it has `swing: -1` (opens north, into the
    room).
  - Window: `{ "kind": "window", "id", "name", "from", "to", "sill", "top" }` (heights above the floor).
- Opening ids must be unique on the floor. Saved layouts refer to door ids in `closedDoors`, so **keep door ids
  stable**; if you remove or replace a door, tell the user that layouts which marked it closed lose that mark.

### Fixtures (`fixtures[]`)

Fixed things that aren't furniture: `post`, `beam`, `counter`, `radiator`, `shelf`, `chimney`, `stairhole`,
`skylight`, `light`, `curtain`, `railing`, `other`.

- `rect`: footprint; `z0`..`z1`: the height range it occupies (a beam under the ceiling: `z0: 2.47, z1: 2.63`).
- `solid` (default true): furniture can't overlap it in that height range. `surface`: things can stand on its top
  (`z1`), e.g. a counter or a shelf beam. Skylights and ceiling lights sit on the ceiling and are `solid: false`.
- `roomKey`: the plan room it belongs to (must be an existing room `key`). `params`: kind-specific extras
  (a curtain's `{state, color}`, a shelf's `shelvesZ`, notes).

### Ceiling

`{ "type": "flat", "h": 2.5 }` or a gable roof with the ridge along x:

```json
{ "type": "gable", "pitchDeg": 38, "northEaveY": 0.87, "northKneewallH": 1.55,
  "southEaveY": 8.33, "southKneewallH": 1.0, "flatH": 2.63 }
```

Height at y = min(flatH, northKneewallH + tan(pitch)·(y − northEaveY), southKneewallH + tan(pitch)·(southEaveY − y)).
`northEaveY`/`southEaveY` are the inner faces of the kneewalls; `flatH` is the flat ceiling between the slopes.

### Ids

Keep every existing `key`/`id` as it is and change only the values: the summary diffs by id, the app's history is
easier to read, and layouts and fixtures refer to them. New things get new, descriptive ids (`z1-shelf-2`).

## 3. Validate and show the change

```sh
node .claude/skills/edit-floorplan/diff-plan.mjs $S/before.json <edited file>
node scripts/plan-data.mjs floor:put <edited file> --env prod --dry-run
```

The dry run validates the plan (schema, duplicate ids, unknown `roomKey`), reads prod and prints
`version N → N+1`, what's added (+), changed (~) and removed (-), and which app rooms each plan room maps to
(`will be created` for new names). It also checks:

- **The version.** "floor changed since you read it: vN → vM" means someone saved in the app meanwhile: run
  `floor:get` again, re-apply your edit to the fresh file, and dry-run again. Don't reach for `--force`.
- **Rooms on another floor.** A room can only be on one floor; a seed that names a room already on another floor
  is refused (move it in the app, or use another room).
- **Geometry.** Openings outside their wall or overlapping each other, and overlapping rooms. Problems the floor
  already had are listed as "Already in the plan"; a **"New problem"** stops the save. Fix it, or pass `--force`
  only if the user wants it saved that way.

- `No person with e-mail …` only matters for rooms that will be created (they'd get no owner); with all rooms
  showing `(id …)` it's harmless.
- `Cannot find package 'zod'`: run `npm ci` first. `no such table: floors`: the floor-planner migration isn't
  applied in that environment; stop and tell the user (don't migrate int/prod yourself).

Also look at what touches the thing you changed: the schema doesn't check geometry between fixtures, walls and
rooms. Moving a post, for example, may leave the beams and the curtain that end at it short or overlapping it
(`z1-post` ↔ `z1-beam-top`, `z1-beam-shelf`, `z1-curtain`); a moved wall may need the adjoining room rects and its
openings moved too. Ask the user whether those should move along rather than silently leaving gaps.

Show the user the field-level diff from `diff-plan.mjs` in plain words ("post z1-post moves 10 cm south:
y 2.49–2.61 → 2.59–2.71"), plus any rooms that would be created or removed from the floor. Ask for a yes.

## 4. Save and commit

1. **After the user's yes**: `node scripts/plan-data.mjs floor:put <edited file> --env prod`. Every save is a new
   version; the user can undo it in the app (Plan tab → history → restore).
2. Make the seed mirror prod:
   - if you edited `data/plan/floor-1.json`, set its `"version"` to the version just saved;
   - if you edited the fetched file, run
     `node scripts/plan-data.mjs floor:get "1st floor" --env prod --out data/plan/floor-1.json` (keep the
     `"version"` it writes).
   Then run `floor:put data/plan/floor-1.json --env prod --dry-run` once more: it must say "Nothing changed".
3. Commit the seed file with a message saying what changed. Tell the user to check it in the Plan tab.

## Adding a new floor

Write a new seed file, e.g. `data/plan/floor-0.json`, with its own `"name"` (e.g. `"Ground floor"`), `"schema": 1`,
a ceiling, rooms (with `roomName`, and `ownerEmail` where a room belongs to someone), walls and fixtures.
`floor:put` creates the floor (version 1) and any missing app rooms; the dry run lists them as "will be created".
Same confirm-save-commit flow.

## Common mistakes

- **Units**: cm instead of m (`170` instead of `1.70`), or a rect given as `[x, y, width, height]` instead of
  `[x0, y0, x1, y1]`.
- **Overlapping room rects** (between rooms, or a room running under a wall). Rooms are inner sizes; walls fill
  the gaps.
- **Openings outside their wall**: `from`/`to` must be along the wall's long axis (x for east-west walls, y for
  north-south walls) and inside its rect. A wall that got shorter can strand its openings.
- **Wrong swing/hinge**: check which side the room is on; `swing` is +y/+x, not "into the room".
- **Forgetting closed doors**: removing or renaming a door id breaks `closedDoors` in saved layouts.
- **Renaming ids or keys** instead of changing values: the diff then shows a removal and an addition, and
  fixtures' `roomKey` can point at a key that no longer exists.
- **`roomName` typos** create a new, empty app room. Check the "App rooms" list in the dry run: every existing
  room should show `(id …)`, not `(will be created)`.
- **Fixtures at the wrong height**: `z0`/`z1` are above the floor, not the ceiling; skylights and lights
  `solid: false`.
- **Saving the seed to the wrong floor**: `floor:put` saves by `"name"`; a changed name creates a new floor.
