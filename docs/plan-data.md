# Plan data script

`scripts/plan-data.mjs` reads and writes floor plans, My furniture and room layouts. It validates everything with
the zod contract in `src/shared/plan.ts` (imported directly; Node 24 strips the types) and talks to D1 through
`cf d1 raw`, with the database IDs from `environments.json`.

```sh
mise run plan:data -- <command> [args] --env dev|int|prod [--dry-run]
# or: node scripts/plan-data.mjs …
```

- `--env dev` is the local database `cf dev` serves (`--local --mode development`; run `mise run db:migrate` first).
  `int` and `prod` are the remote databases.
- `--dry-run` still reads the database (for the summary), then prints the SQL it would run and writes nothing.
- Writes go as one batch, which D1 runs as one transaction.

## Commands

| Command | What it does |
|---|---|
| `rooms:list` | Rooms (id, name, owner, floor), people and floors. |
| `floor:get <floorName\|id> [--out file]` | Writes the floor as a seed plan (to stdout without `--out`). |
| `floor:put <file> [--expect-version N] [--force]` | Saves a seed plan as the next version of the floor with the same `name` (or creates it), if the floor is still at the file's `version`. |
| `furniture:upsert <file…>` | Inserts or updates My-furniture models by `key`. Each file holds one model or an array. |
| `layout:put <room> <file>` | Saves a layout `{name, placements, closedDoors, ownerEmail?}` in a room; updates the layout with that name if there is one. `--activate` makes it the active layout; a room's first layout is active anyway. |
| `layout:import <room> <file> [--name "…"] [--mine] [--offset x,y]` | Converts a layout code from the Zimmer 1 artifact's Save tab (`{zimmer1: 1, lib, mine, items, s}`) into a layout. `--mine` also imports the code's saved layouts. Coordinates are shifted by (9.91, 0.87) into floor coordinates. |

`<room>` is a room id, a room name (case-insensitive; ’ and ' are the same) or a plan room key such as `z1`.

## Seed plans

A seed plan is a `FloorPlan` plus a `name`, where each room may say `roomName` (and `ownerEmail`) instead of `roomId`:

- Rooms are matched by name in the target database. Missing rooms are created (shared, or owned by `ownerEmail`
  if that person exists, sorted last). Existing rooms are never renamed, re-owned or deleted.
- `roomName: null` means a space that isn't an app room (use `label`). Without `roomName`, `roomId` is used as given.
- The rooms on the plan get `rooms.floor_id`; rooms no longer on it lose it.
- Saving works like the app's `PUT /api/floors/:id/plan`: version + 1, a history row, history pruned to 50 versions.
  It saves a new version even when nothing changed; the summary says so.
- The file's `version` (which `floor:get` writes), or `--expect-version N`, is the version the floor must still be
  at: if someone saved since, `floor:put` stops with "floor changed since you read it: vN → vM; run floor:get
  again". A file without `version` saves with a warning. `--force` saves anyway.
- A room that is already on another floor is refused (a room is on one floor only).
- Openings outside their wall or overlapping, and overlapping rooms, are reported. Problems the floor already had
  are only listed; new ones stop the save unless `--force` is given.

`floor:get` writes the same format (with `roomName` and `roomId`), so get → edit → `floor:put --dry-run` → `floor:put`
is the editing loop. Because names win over ids, a file from one environment can be put into another.

Layout files may name a model by `modelKey` instead of `modelId` in each placement.

## Initial data

```sh
mise run plan:data -- floor:put data/plan/floor-1.json --env prod --dry-run   # check, then without --dry-run
mise run plan:data -- furniture:upsert data/furniture/*.json --env prod
mise run plan:data -- layout:put z1 data/plan/zimmer1-start-layout.json --env prod
```

- `data/plan/floor-1.json`: the 1st floor from the "Bleumatthöhe 6 – Obergeschoss 3D" artifact, with Zimmer 1 in
  the detail of the "Zimmer 1 planner" artifact (each room's `note` says where its sizes come from). Zimmer 1 is
  linked to the production room "Gideon’s Zimmer".
- `data/furniture/*.json`: pipe wardrobe, OMHU Teddy sofa, Pappbett, Artemide Nessino.
- `data/plan/zimmer1-start-layout.json`: Zimmer 1 with only the pipe wardrobe (3 modules, flush in the south-east
  corner, east door closed).
- `data/plan/zimmer1-layout-code.sample.json`: a made-up layout code showing the format `layout:import` reads.
