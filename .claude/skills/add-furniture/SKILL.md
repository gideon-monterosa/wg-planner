---
name: add-furniture
description: Add or update a piece in the WG Planner's "My furniture" from a product link, photos or measurements ("add my new sofa", "here's the lamp I'm considering", "the desk is actually 1.40 wide"). Writes data/furniture/<key>.json and saves it to the live (prod) database with scripts/plan-data.mjs after a dry run and the user's yes.
---

# Add furniture to My furniture

A My-furniture model is one JSON file in `data/furniture/<key>.json`, validated by `FurnitureModelInputSchema` in
`src/shared/plan.ts` and written to the database with `scripts/plan-data.mjs furniture:upsert` (see
`docs/plan-data.md`). The user's live app is **prod**; `int` is for testing, `dev` is the local database.

## 1. Gather the facts

From the product page, photos or what the user says. If a page can't be fetched, say so and ask for the numbers
(or a screenshot) rather than guessing silently; if you do estimate something, say what and put it in `notes`.

| Field | What | Example |
|---|---|---|
| `key` | Stable kebab-case id (letters, digits, `-`, `_`; ≤ 40 chars). Reusing an existing key **updates** that model. Check `ls data/furniture/` first. | `"hay-mags-sofa"` |
| `name` | Short, with the variant/colour. ≤ 60 chars. | `"HAY Mags sofa 2.5 (olive)"` |
| `w`, `d`, `h` | Metres. The **footprint**: `w` = width along the front, `d` = depth front to back, `h` = total height. Product pages give cm: divide by 100. Include legs, armrests, overhangs. | `2.28`, `0.97`, `0.67` |
| `color` | Main colour as `#rrggbb` (pick from the photo; the main fabric/wood/lacquer). | `"#6b6b3a"` |
| `priceCents` | Price in CHF × 100, an integer; `null` if unknown. | CHF 1'895.– → `189500` |
| `url` | Shop/product URL, or `""`. | |
| `status` | `"own"` (they have it) or `"considering"` (default). | |
| `ownerEmail` | E-mail of the person it belongs to; leave it out for a shared piece. The script resolves it to the person (`rooms:list` shows the people). | `"gideon.monterosa@gmail.com"` |
| `notes` | Where the sizes come from, variant, anything estimated. ≤ 2000 chars. | |
| `kind`, `style`, `params` | See step 2. | |

`itemId` (link to a moving-list item) is optional; leave it out unless the user asks.

## 2. Choose how it looks

Prefer, in this order:

1. **A catalog kind** when a generic look is fine (a plain bed, a box shelf, a rug). The planner draws it from
   `w/d/h/color`. Catalog kinds (if `src/web/planner/catalog.ts` exists, its labels are authoritative):

   | Kind | Meaning |
   |---|---|
   | `bed` | Bed (frame + mattress) |
   | `nightstand` | Bedside table |
   | `wardrobe` | Closed wardrobe / cupboard |
   | `rail` | Free-standing clothes rail (`params.clothes: false` hides the clothes) |
   | `dresser` | Chest of drawers, sideboard |
   | `shelf` | Standing shelf / bookcase |
   | `box` | Box, crate, cube storage |
   | `sofa` | Sofa |
   | `beanbag` | Beanbag |
   | `pouf` | Pouf / footstool |
   | `chair` | Chair, armchair |
   | `table` | Rectangular table |
   | `rtable` | Round table |
   | `desk` | Desk |
   | `tv` | TV on its own floor stand |
   | `tvunit` | TV lowboard (`params.sw`) |
   | `speaker` | Speaker — **on top** |
   | `ttv` | TV standing on a piece — **on top** |
   | `tlamp` | Table lamp — **on top** |
   | `tplant` | Plant on a piece — **on top** |
   | `tdecor` | Decoration on a piece — **on top** |
   | `lamp` | Floor lamp |
   | `plant` | Floor plant |
   | `mirror` | Standing mirror |
   | `rug` | Rug (doesn't block anything) |
   | `wtv` | TV on the wall — **wall** |
   | `wshelf` | One wall shelf — **wall** |
   | `wshelves` | Set of wall shelves — **wall** |
   | `wcab` | Wall cabinet — **wall** |
   | `wart` | Picture / poster — **wall** |
   | `wlamp` | Wall lamp — **wall** |
   | `wmirror` | Wall mirror — **wall** |
   | `wrail` | Wall-mounted clothes rail — **wall** |
   | `wrail2` | Two-level wall clothes rail — **wall** |
   | `crail` | Angled rail between two walls (`params.mA`, `params.mB`: `"auto" \| "wall" \| "side" \| "foot"`) — **wall** |
   | `pipe` | Modular pipe wardrobe (`params.mods`: `"hang" \| "double" \| "shelf"` per module, `params.mw` module width) |

   **On top** kinds stand on another piece or on a surface fixture (counter, beam shelf); **wall** kinds hang on a
   wall at a height. Every other kind, including `parts`, stands on the floor and blocks it.

2. **A style**: `style` is only for three detailed looks that exist in code: `"teddy"` (kind `sofa`, OMHU Teddy,
   `params.cfg: "sofa" | "bed" | "pit"`), `"papp"` (kind `bed`, Pappbett), `"nessino"` (kind `tlamp`, Artemide
   Nessino). Don't invent styles.

3. **`kind: "parts"`** for anything with its own look: a list of primitives (box, rounded box, cylinder, sphere,
   lathe profile) in the piece's own coordinates. **Read `parts-guide.md` in this folder** before writing one; it
   explains the coordinates (origin at the centre of the footprint on the floor, u = width, v = depth with +v the
   front, z up), the primitives and has worked examples. Keep it plausible but simple: 5–25 parts, at most 80.

   A `parts` piece always stands on the floor. For something that stands on furniture or hangs on a wall (a table
   lamp, a picture), use the on-top or wall kind instead, even if the look is generic, and say so to the user.

4. **A code change** when the piece needs *behaviour*, not just a look: configurable setups (like the Teddy's
   sofa/bed/pit), modules the user adds and removes (like the pipe wardrobe), parts that move or open. Don't
   force it into `parts`; tell the user, propose a new kind or style in `src/shared/plan.ts` and
   `src/web/planner/kinds/` as a normal change, and offer a `parts` or catalog stand-in meanwhile.

## 3. Write and check the file

Save `data/furniture/<key>.json` (one object; look at the existing files there for the shape). Then:

```sh
node .claude/skills/add-furniture/check-parts.mjs data/furniture/<key>.json      # schema + parts bounds, offline
node scripts/plan-data.mjs furniture:upsert data/furniture/<key>.json --env prod --dry-run
```

`check-parts.mjs` validates the model and, for `parts`, reports any part outside `w × d × h`. The dry run reads
prod, prints `insert` / `update (changed columns)` / `unchanged`, and the SQL it would run; it writes nothing.

- `No person with e-mail …`: the owner would be left empty. Check the e-mail with
  `node scripts/plan-data.mjs rooms:list --env prod` (on a fresh local dev database there are no people, so the
  warning is expected there).
- `Cannot find package 'zod'`: run `npm ci` first.
- `no such table: furniture_models`: the floor-planner migration isn't applied in that environment yet. Stop and
  tell the user; don't run migrations on int/prod yourself.

## 4. Confirm, save, commit

1. Show the user the summary: name, kind (and why), `w × d × h`, colour, price, status, owner, and the dry-run line
   (`insert` or `update (…)`). For `parts`, list the main shapes in a sentence.
2. **Only after the user says yes**, run it for real:
   ```sh
   node scripts/plan-data.mjs furniture:upsert data/furniture/<key>.json --env prod
   ```
   Never write to prod without that yes. For trying things out, use `--env dev` (local, after `mise run db:migrate`).
3. Commit the JSON file (`git add data/furniture/<key>.json`), so the repo mirrors prod.
4. Tell the user to open the **Plan** tab → My furniture, place it, and check how it looks in 3D. If something looks
   off, adjust the file and repeat steps 3–4 (same `key`, so it updates).
