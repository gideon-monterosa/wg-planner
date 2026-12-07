# Describing a piece with `parts`

A `parts` model is drawn from a list of primitives (`params.parts`, 1–80 of them). Use it for anything with its own
look that no catalog kind captures. Aim for **5–25 parts**: enough to recognise the piece from across the room
in the 3D view, not a CAD model.

## Coordinates

Every part is placed in the piece's own coordinates, in metres:

- **Origin**: the centre of the footprint, on the floor.
- **u**: along the width `w` (left to right when you face the front). The piece spans `-w/2 … +w/2`.
- **v**: along the depth `d`. **+v is the front** (the side you sit on or open from). The back is at `-d/2`.
- **z**: up from the floor, `0 … h`.

Keep every part inside that box (±1 cm). `w × d` is the footprint the planner checks for collisions, so it has to
contain the whole piece, legs and overhangs included. `check-parts.mjs` tells you if a part sticks out.

When the piece is placed with rotation 0, its front faces south (+y on the plan); the user turns it in the app.

## Primitives

`at` is always `[u, v, z]`. `color` is optional (`#rrggbb`) and defaults to the model's `color`.

| Shape | Fields | `at` is | Notes |
|---|---|---|---|
| `box` | `size: [su, sv, sz]`, `radius?` | the box's centre | `radius` rounds the edges (keep it below half the smallest side). |
| `cylinder` | `radiusTop`, `radiusBottom`, `height`, `axis?` (`"z"` default, `"u"`, `"v"`) | the cylinder's centre | Different radii give a cone or a tapered leg; `radiusTop: 0` gives a point. With axis `u`/`v` it lies on its side and "top" is the +u/+v end. |
| `sphere` | `radius`, `scale?: [su, sv, sz]` | the sphere's centre | `scale` stretches it into an ellipsoid (cushions, a bulb, a seat pad). |
| `lathe` | `profile: [[r, z], …]` (2–64 points) | the point on the vertical axis where profile z = 0 | The profile is turned around the vertical axis: lamp shades, vases, bowls, turned legs, round bases. `r ≥ 0`; z can be negative. Order the points from bottom to top; end at `r = 0` to close the top. |

There is **no rotation**: every box is axis-aligned and every lathe is vertical. Approximate slanted legs or a
tilted backrest with an upright box, or two stacked boxes; a shade or cone with a lathe or a cylinder with two radii.

Box `at` is the centre, so a box standing on the floor with height `sz` has `at[2] = sz / 2`. The same goes for an
upright cylinder (`at[2] = height / 2`).

## Example 1: round side table (Ø 45 cm, 55 cm high)

```json
{
  "key": "round-side-table",
  "name": "Round side table (oak)",
  "kind": "parts",
  "w": 0.45, "d": 0.45, "h": 0.55,
  "color": "#b58b5a",
  "params": {
    "parts": [
      { "shape": "cylinder", "at": [0, 0, 0.54], "radiusTop": 0.225, "radiusBottom": 0.225, "height": 0.02 },
      { "shape": "cylinder", "at": [0, 0, 0.275], "radiusTop": 0.025, "radiusBottom": 0.025, "height": 0.51, "color": "#2b2b2b" },
      { "shape": "cylinder", "at": [0, 0, 0.01], "radiusTop": 0.17, "radiusBottom": 0.18, "height": 0.02, "color": "#2b2b2b" }
    ]
  }
}
```

(A plain round table with nothing special is also just catalog kind `rtable`; use parts when the look matters.)

## Example 2: Eames-style shell chair (DSW)

Shell seat and back as rounded boxes, four wooden legs, the metal "Eiffel" cross wires as thin boxes. The back is at
-v, the front edge of the seat at +v.

```json
{
  "key": "eames-dsw-white",
  "name": "Eames-style chair (white, oak legs)",
  "kind": "parts",
  "w": 0.47, "d": 0.5, "h": 0.81,
  "color": "#f2f0eb",
  "params": {
    "parts": [
      { "shape": "box", "at": [0, 0.04, 0.44], "size": [0.465, 0.42, 0.05], "radius": 0.02 },
      { "shape": "box", "at": [0, -0.2, 0.64], "size": [0.44, 0.05, 0.34], "radius": 0.02 },
      { "shape": "box", "at": [0, -0.15, 0.48], "size": [0.44, 0.1, 0.06], "radius": 0.025 },
      { "shape": "box", "at": [0, 0.03, 0.4], "size": [0.26, 0.26, 0.03], "color": "#1f1f1f" },
      { "shape": "cylinder", "at": [-0.2, 0.22, 0.2075], "radiusTop": 0.014, "radiusBottom": 0.011, "height": 0.415, "color": "#c79a64" },
      { "shape": "cylinder", "at": [0.2, 0.22, 0.2075], "radiusTop": 0.014, "radiusBottom": 0.011, "height": 0.415, "color": "#c79a64" },
      { "shape": "cylinder", "at": [-0.2, -0.22, 0.2075], "radiusTop": 0.014, "radiusBottom": 0.011, "height": 0.415, "color": "#c79a64" },
      { "shape": "cylinder", "at": [0.2, -0.22, 0.2075], "radiusTop": 0.014, "radiusBottom": 0.011, "height": 0.415, "color": "#c79a64" },
      { "shape": "box", "at": [0, 0.22, 0.2], "size": [0.4, 0.006, 0.006], "color": "#1f1f1f" },
      { "shape": "box", "at": [0, -0.22, 0.2], "size": [0.4, 0.006, 0.006], "color": "#1f1f1f" },
      { "shape": "box", "at": [-0.2, 0, 0.2], "size": [0.006, 0.44, 0.006], "color": "#1f1f1f" },
      { "shape": "box", "at": [0.2, 0, 0.2], "size": [0.006, 0.44, 0.006], "color": "#1f1f1f" }
    ]
  }
}
```

## Example 3: floor lamp with a lathe shade (Ø 44 cm, 1.60 m)

```json
{
  "key": "floor-lamp-linen",
  "name": "Floor lamp (linen shade)",
  "kind": "parts",
  "w": 0.44, "d": 0.44, "h": 1.6,
  "color": "#e9e1d0",
  "params": {
    "parts": [
      { "shape": "cylinder", "at": [0, 0, 0.0125], "radiusTop": 0.14, "radiusBottom": 0.15, "height": 0.025, "color": "#2b2b2b" },
      { "shape": "cylinder", "at": [0, 0, 0.69], "radiusTop": 0.012, "radiusBottom": 0.012, "height": 1.33, "color": "#2b2b2b" },
      { "shape": "sphere", "at": [0, 0, 1.36], "radius": 0.05, "color": "#fff3d6" },
      { "shape": "lathe", "at": [0, 0, 1.3], "profile": [[0.22, 0], [0.2, 0.1], [0.14, 0.3], [0, 0.3]] }
    ]
  }
}
```

## Tips

- Start from the big shapes (seat, top, carcass, shade), then legs and handles. Skip screws, seams and text.
- Use the product colour for `color` and give only the contrasting parts (legs, frame, cushions) their own colour.
- Drawers and doors: a thin box (1 cm) slightly in front of the carcass (`v` = `d/2 - 0.005`) in a darker shade, or
  thin boxes as handles.
- Cushions and upholstery: boxes with a `radius` of 3–6 cm, or flattened spheres.
- Run `node .claude/skills/add-furniture/check-parts.mjs data/furniture/<key>.json` after every edit.
