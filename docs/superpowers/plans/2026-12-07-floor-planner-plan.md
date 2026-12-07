# Floor planner in WG Planner: plan

Date: 2026-12-07. Status: **draft for Gideon's review, not implemented.**
Builds on the v1 spec (`docs/superpowers/specs/2026-11-18-wg-planner-design.md`, section 8 "Floor plan") and the current code on `main`.

Sources this plan is built from:
- **"Zimmer 1 planner"** artifact (claude.ai, last changed 2026-11-30): the detailed one-room planner with 3D, furniture kinds, checks and saved layouts. Saves only in the browser.
- **"Bleumatthöhe 6 – Obergeschoss 3D"** artifact (2026-11-28): the whole 1st floor (9 rooms, walls, doors, windows, stair hole, gable roof) from the 1975 plan "Grundriss 1. Stock".

## Goal

Plan rooms online, in the app everyone already uses, instead of in a claude.ai artifact that only lives in one browser.

1. A **Plan** tab that shows the whole floor and lets you open one room to furnish it in plan view and 3D.
2. **Floor plans are editable** in the app: room sizes, doors, windows, fixed things (post, counter, radiator), ceiling heights.
3. **All rooms of the house**, not only Zimmer 1.
4. **My furniture**: your own pieces (Teddy sofa, Pappbett, Nessino, pipe wardrobe…) as reusable models.
5. **Data comes in through Claude Code**, not through AI on the website: an agent writes rooms and furniture into the database with a script, packaged as two skills.

**Non-goals:** AI chat or AI features on the website. Live multi-user editing. Pictures and textures for furniture. Non-rectangular rooms (every room in the 1st floor plan is built from axis-aligned rectangles; slanted walls are out of scope).

## What to keep from the artifacts

| Artifact feature | Decision | Why |
|---|---|---|
| Plan view (2D, from above), 3D orbit view | **Keep** | The core of planning. |
| Walk mode (first person, joystick) | **Keep, later phase** | Cheap once the 3D scene exists; nice for checking how a room feels. |
| Select, drag, turn, nudge with arrows, snap to walls, duplicate, delete, undo | **Keep** | Basic editing. |
| Fit warnings: hits a wall/post/counter, too tall under the slope, in a door swing, overlaps another piece | **Keep** | The most useful part for an attic room. |
| Clearance lines (cm to the next wall or piece) | **Keep** | |
| Measure tool | **Keep** | |
| Doors: mark one as closed ("not in use") | **Keep** | Changes what counts as blocking. |
| Generic furniture catalog (beds, storage, seating, tables, TV, lamps, plants, rugs, wall pieces, pipe rails) | **Keep** | Moves into code as a fixed catalog. |
| "On top" pieces (lamps, plants, TV on a sideboard) and wall-mounted pieces, things on top moving with their base | **Keep** | |
| Detailed models: Teddy sofa (sofa/bed/pit setups), Pappbett, Nessino, pipe wardrobe with modules, angled rails | **Keep** | They become furniture *kinds* in code. |
| **My furniture** library (own / considering, price, shop link) | **Keep, now shared in the database** | Request. |
| **My layouts** (save, load, copy, overwrite, rename) | **Keep, now in the database** | Lets flatmates see each other's layouts too. |
| Room facts (area, area with ceiling ≥ 2.20 m) | **Keep, computed for every room** | |
| Design check (walking paths, bed headboard, TV distance, desk light, layered lighting…) | **Keep, later phase, generalized** | Useful, but today it hard-codes Zimmer 1's window and doors. Needs to read them from the room data first. |
| **Layout ideas** (T1…H, filters, the layout browser bar, auto rugs and lamps) | **Not now** | Not needed for now (Gideon). The artifacts themselves stay untouched; they're only inspiration. |
| Save tab (copy/paste a layout code) | **Drop** | The database replaces it. `layout:import` can bring the artifact layout over later. |
| Zimmer 1 sliders (kneewall, pitch, post, niche, counter, corner shelf) and the "pipe wardrobe spot" buttons | **Replace** | By the general floor plan editor. |
| Curtain between the beams (open/closed/none, colour) | **Keep as a generic fixture** | A "curtain" fixture any room can have. Low priority. |

## Data model (migration `0004_floor_plan.sql`)

Geometry and layouts are stored as **JSON documents validated by zod**, with ordinary tables around them. Reasons: one row write per save (D1 Free allows 100k writes a day), a whole floor fits easily in one row, and an agent can write one JSON file instead of many rows.

- **`floors`**: `id`, `name` ("1st floor"), `sort`, `plan_json`, `version` (int, bumped on every save), `updated_by`, `updated_at`.
- **`floor_plan_history`**: `floor_id`, `version`, `plan_json`, `updated_by`, `created_at`. Keeps the last 50 versions per floor so a bad edit (by a person or an agent) can be undone.
- **`rooms`** (existing) gains `floor_id` (nullable). A room with a shape appears on the plan; rooms without one (for example "Storage" used only as a category) don't. The moving list keeps working exactly as now.
- **`furniture_models`** ("My furniture"): `id`, `key` (stable text id, for example `teddy-sofa`, used by the skill to update instead of duplicating), `name`, `kind`, `w`, `d`, `h` (metres), `color`, `params_json` (kind-specific: wardrobe modules, Teddy setup, or primitive parts, see below), `status` (`own` | `considering`), `owner_person_id` (nullable = shared), `url`, `price_cents`, `item_id` (nullable link to a moving-list item), `created_at`, `updated_at`.
- **`layouts`**: `id`, `room_id`, `name`, `owner_person_id`, `is_active` (one active layout per room, partial unique index), `placements_json`, `doors_json` (which doors are closed), `version`, `updated_by`, `updated_at`.
  - A **placement** is `{id, modelId?, kind, name, x, y, rot, z?, w, d, h, color, params?}`. Placing a My-furniture model copies its size and look and keeps `modelId`, so "update in My furniture" works as in the artifact.

### The floor plan JSON (`src/shared/plan.ts`, the contract for the app *and* the agents)

All values in metres. One coordinate system per floor: x to the east from the balcony edge, y to the south from the north eave wall, as in the Obergeschoss artifact. Zimmer 1's local coordinates map to floor coordinates by adding (9.91, 0.87).

- `ceiling`: the floor's roof model. `{type: "gable", pitchDeg, northEaveY, northKneewallH, southEaveY, southKneewallH, flatH}`, or `{type: "flat", h}` for a floor without a slope. Today's values: pitch 38°, eaves at y 0.87 and 8.33, kneewalls 1.55 m and 1.00 m, flat ceiling 2.63 m. A room may override it.
- `rooms[]`: `{roomId, floor: "parquet" | "tile" | "rough" | "cement", rects: [[x0, y0, x1, y1], …]}`. Inner, finished-wall sizes. A room is the union of its rectangles (Zimmer 1 = 3 rectangles plus the niche).
- `walls[]`: `{x0, y0, x1, y1, kind: "interior" | "gable" | "eave", openings: [...]}`. Kept explicit, as in the Obergeschoss artifact, because wall thicknesses differ (0.12 / 0.24 / 0.27 m) and walls are shared between rooms.
  - An opening is a door `{kind: "door", from, to, height, hinge: "start" | "end", swing: 1 | -1, name}` or a window `{kind: "window", from, to, sill, top}`, positioned along the wall.
- `fixtures[]`: fixed things that aren't furniture, as boxes with a height range: post, beam, Wäscheabwurf counter, radiator, built-in shelf, chimney, stair hole, skylight, curtain. Each has `{kind, name, rect, z0, z1, roomId?}`, plus `surface: true` when things can stand on it (the counter, the beam shelf, the corner shelf).
- `labels` is not stored; names come from `rooms`.

The editor and the agents only ever change this document. Walls, fixtures and checks all read from it, so nothing about Zimmer 1 stays hard-coded.

## API (Hono, same rules as today: JSON only, Access identity, zod validation)

- `GET /api/floors` → floors with their plan and version.
- `PUT /api/floors/:id/plan {plan, version}` → saves the whole plan. If `version` isn't the current one: **409 conflict**, and the app offers "reload" (someone else saved in between). Writes a history row.
- `GET /api/floors/:id/history`, `POST /api/floors/:id/restore {version}`.
- `GET/POST/PATCH/DELETE /api/furniture` (My furniture).
- `GET /api/rooms/:id/layouts`, `POST` (new or copy), `PATCH /api/layouts/:id` (rename, set active), `PUT /api/layouts/:id/placements {placements, doors, version}` with the same 409 rule, `DELETE`.
- Who may edit: **everyone can see and edit everything** (Gideon's decision, same as the v1 rule). The history makes mistakes reversible.

## Web

- **Navigation:** a fourth tab **Plan** (List · Ideas · Plan · Overview). The planner code (three.js, about 170 KB gzipped) is **loaded only when the Plan tab opens**, so the list stays as fast as now.
- **`/plan` (floor view):** the whole floor in plan view or 3D, rooms labelled with name, owner and area. Tap a room to open it.
- **`/plan/:roomId` (room planner):** the Zimmer 1 artifact's layout: the canvas fills the screen, the panel is on the right on desktop and a bottom sheet on phones.
  - Panel tabs: **Furnish** (selected piece, My furniture, catalog, pieces in the room, My layouts) · **Check** (later phase) · **Room** (facts, show/hide options, edit shape).
  - The active layout **autosaves** one second after a change (after a drag ends, not during it).
  - Neighbouring rooms are drawn greyed out around the room, so doors and walls make sense.
- **Room shape editor** (Room → "Edit shape"), in plan view:
  - Drag the edges of a room's rectangles. Snap to 1 cm, and to neighbouring walls within 5 cm. Or type exact numbers.
  - Add or remove a rectangle (for a niche or alcove).
  - Add, move and resize doors and windows on a wall: drag along the wall, set width and swing side.
  - Add, move and delete fixtures, with a height range.
  - Ceiling: kneewall height, pitch, flat ceiling height, with live headroom lines (1.50 / 2.00 / 2.20 m).
  - **Rename a room and set its owner** right in the editor: tap the room, edit its name inline, pick the owner. This writes to the existing `rooms` table, so the moving list updates too.
  - "Save shape" writes a new plan version; "History" lists versions and restores one.
- **Furniture warnings stay live** while editing the shape, so you can see immediately if a change makes the wardrobe too tall.

### Code structure (ported from the artifact, split so it can be tested)

- `src/shared/plan.ts`: zod schemas and types (FloorPlan, FurnitureModel, Placement, Layout). Shared by the Worker, the web app and the seed script.
- `src/web/planner/geometry.ts`: pure functions, no three.js. Ceiling height at a point, free floor, wall test, door swings, overlap, clearances, surface under a piece, area and headroom area. **Unit tested**, with cases taken from the artifact (for example: the 2.70 m pipe wardrobe on the south wall fits; a 2.20 m wardrobe under the kneewall is too tall; a bed in the west door's swing warns).
- `src/web/planner/kinds/`: one file per furniture kind, building the three.js meshes (bed, sofa, teddy, papp, nessino, pipe, rails, lamp, TV, shelf…), plus a generic **`parts`** kind (see the skill below).
- `src/web/planner/scene.ts`: one imperative three.js scene controller (cameras, controls, picking, drag, labels). React talks to it through a small API. Plain three.js rather than react-three-fiber, so the artifact code ports almost one to one.
- `src/web/pages/Plan*.tsx` + panel components: React, Tailwind, the app's existing tokens and dark mode.
- Upgrade note: the artifacts use three r128 from a CDN. The app uses the current `three` npm package, so lighting needs retuning (light intensities changed in r155) and OrbitControls comes from `three/addons`.

## Getting data in: scripts and skills

Everything an agent writes goes through **one script**, so the data is always validated the same way:

`node scripts/plan-data.mjs <command> --env dev|int|prod [--dry-run]`
- `floor:get <floorId>` writes the current plan to a file. `floor:put <file>` validates it with the zod schema, shows a summary of what changes (rooms, walls, fixtures added, moved, removed) and saves it as a new version.
- `furniture:upsert <file>` validates one or more models and inserts or updates them by `key`.
- `layout:import <roomId> <file>` imports a layout code from the artifact's Save tab.
- It uses `cf d1 execute` with the D1 ids from `environments.json`, like the existing mise tasks. `--dry-run` prints the SQL without running it.

Two project skills in `.claude/skills/`:

1. **`add-furniture`**: "add my new sofa", a product link, photos or measurements → a furniture model in My furniture.
   - The agent reads the product page or photos, takes width, depth and height, colour, price and link, and picks a kind.
   - Simple pieces use a catalog kind (bed, shelf, table…).
   - Anything with its own look is described as **`parts`**: a list of primitives in the piece's own coordinates (box, rounded box, cylinder, sphere, lathe profile), each with a colour. This covers most real furniture **without a code change**; the Nessino lamp, for example, is a lathe profile plus a cylinder.
   - Only if a piece needs behaviour (configurable setups like the Teddy, modules like the pipe wardrobe) does the skill say so and propose a new kind in code as a normal change.
   - It runs the script against **prod** after showing you the dry run, and reminds you to check it in the app.
2. **`edit-floorplan`**: "add the ground floor from this plan photo", "the post is 1.70 m from the kneewall", "the bath was renovated, here's a photo".
   - The agent reads the current plan with `floor:get`, edits the JSON, runs `floor:put --dry-run`, shows you the summary, then saves. Every save is a version you can restore in the app.

The schema migration is a normal migration file. The **initial data** (the 1st floor, Zimmer 1's details, your four My-furniture pieces, your current layout) is loaded with the same script, not with a migration, because the room ids differ between dev, integration and production.

## Initial data

- **1st floor**, from the Obergeschoss artifact: Zimmer 1, Gast, Estrich, Halle, Eltern, Bad, Dusche, Kind 2, Balkon, with all walls, doors, windows, the stair hole and both chimneys.
- **Zimmer 1's detail** from the Zimmer 1 artifact replaces the coarser version: the niche, post, beams, Wäscheabwurf counter, radiator, corner shelf, skylight, ceiling lights, and the measured sizes (west door at 0.13, east door at 4.10, and so on).
  - The two artifacts disagree in small ways (counter 2.29 vs 1.74 m from the corner, niche depth). **The newer Zimmer 1 values win.**
- Room owners and names come from the production `rooms` table as far as possible (read-only query when the data is prepared). Each floor-plan room is linked to an app room by name. Missing rooms are created, for example "Gast", "Eltern", "Kind 2", "Bad". Existing rooms aren't renamed or deleted. The "No room" behaviour and items stay untouched.
- **My furniture:** pipe wardrobe (3 modules), OMHU Teddy sofa (moss, chrome, CHF 1,895, with link), Pappbett 2.0 140×200, Artemide Nessino (orange). Same sizes and links as in the artifact.
- **Your current Zimmer 1 layout:** later (see the answers below). For now Zimmer 1 starts with only the pipe wardrobe placed.

## Phases and how agents build it

Each task is one agent with a narrow brief, in its own worktree, reviewed before merge, like the earlier plans. Tasks in the same phase run in parallel.

| Phase | Task | Depends on |
|---|---|---|
| **0** | **Contract:** `src/shared/plan.ts` (zod schemas and types) + migration `0004_floor_plan.sql`. Small and sequential, because everything else builds on it. | – |
| **1** | **A · API:** routes, version/409 handling, history, Worker tests. | 0 |
| | **B · Geometry:** port the pure functions from both artifacts, generalized to read the plan JSON; unit tests with artifact cases. | 0 |
| | **C · Furniture kinds:** port every mesh builder into `kinds/`, add the `parts` kind, plus a small dev page that renders every kind for a visual check. | 0 |
| | **D · Data:** `scripts/plan-data.mjs`; convert both artifacts into a floor plan JSON and My-furniture JSON; import your layout; load everything into dev. | 0 |
| **2** | **E · Room planner:** scene controller + Furnish and Room panels, autosave, layouts, undo, measure, warnings, clearances, doors. Phone and desktop. | B, C, A |
| | **F · Floor view + Plan tab:** the whole-floor view, lazy loading, navigation. | B, C, A |
| **3** | **G · Shape editor:** dragging edges, openings and fixtures, ceiling, history/restore. | E |
| | **H · Skills:** `add-furniture`, `edit-floorplan`, tested end to end on dev (add the Nessino from its link; move the post 10 cm). | D |
| **4** | **I · Check tab:** the design check, generalized to any room. **Walk mode.** | E |
| | **J · Review and ship:** a read-only audit at 375 and 1280 px, light and dark; fixes; deploy to integration; load the data on integration; your go; then `mise run release`, and load the data on production. | all |

Phases 0–2 already give you what the artifact does today, but online and shared. Phase 3 adds floor-plan editing and the skills; phase 4 adds the check and walk mode.

**Verification per task:** unit tests (`mise run test`) and typecheck. For UI tasks, the dev server in the preview browser, with screenshots at phone and desktop width.

## Answered by Gideon (2026-12-07)

No questions are open.

- **Edit rights:** everyone can see and edit every room's plan, layouts and My furniture, as with the moving list. The version history is the safety net.
- **Link to the moving list:** later. `furniture_models.item_id` is stored now, with no UI in this round.
- **AI link import plan** (`2026-11-19-ai-link-import-plan.md`): **shelved completely.** No AI on the website; agents do the data entry.
- **Ground floor:** later. Only the 1st floor is planned in this round; the ground floor comes later with the `edit-floorplan` skill.
- **Current artifact layout:** imported later with `layout:import`. Zimmer 1 starts with only the pipe wardrobe placed.
- **Who lives where:** taken from the production rooms as far as possible (task D reads them read-only). Renaming a room and setting its owner must be easy in the floor plan editor.
- **Layout ideas:** the artifacts are only inspiration and stay untouched. Layout ideas are not built now. The app's Ideas tab stays.

## Decisions made without your input (easy to change)

- JSON documents for geometry and layouts, instead of one row per wall or per piece.
- Plain three.js, not react-three-fiber.
- Only axis-aligned rectangular rooms.
- The fourth bottom tab is called "Plan".
- Skills write to production after a dry run you see, instead of to integration first.
- Newer Zimmer 1 measurements win over the Obergeschoss artifact where they differ.
