# Room planner: phone layout and design pass

Date: 2026-12-14. Asked for by Gideon: "really hard to use on my iPhone Duo, and the design doesn't match the rest of the app".
Checked on an iPhone Duo simulator (Safari). Page sizes there: **folded 382×580**, **unfolded 951×537** (34 px home-indicator inset at the bottom), **unfolded upright about 669×800**.

## What's wrong

Hard to use:
1. Folded, the panel takes 46% of the height, the two bars another 110 px. The room is drawn 190 px wide, so furniture is a few pixels deep and can't be dragged with a finger.
2. Selecting a piece shows its Name field first. Turn / Duplicate / Delete are half cut off, and everything else needs scrolling in a 180 px window.
3. Furnish is one long scroll: doors, my furniture, generic pieces, pieces in the room, layouts.
4. Unfolded, the toolbar wraps to two rows, and the room name appears twice.
5. A three-line hint covers the room on every mode change.
6. Labels overlap (ceiling heights on top of each other, furniture names over fixture names).
7. Walk mode keeps the whole panel open, so you look through a slit.

Doesn't match the app:
8. Black filled buttons and tabs, yellow selection; the app uses blue (`--accent-fill`) for both.
9. Floating shadow chips and many odd text sizes (11.5 / 13 / 13.5 / 14.5 px); the app uses bordered surfaces and `text-sm` / `text-xs`.
10. Plan view has glossy wood and white walls; the floor overview has flat tints and dark walls. They should look like the same plan.
11. Raw kind ids ("tlamp") on My furniture.

## Target

**Below 768 px wide: the plan fills the screen, with a bottom sheet over it.**
- The sheet has three stops: *peek* (handle + tabs, or the selected piece's bar), *half* (~50%), *full* (~92%). Drag the handle or tap it. It opens at peek.
- The controller gets the covered pixels through `setInsets({ top, bottom })`, so the room fits what's visible. At full the plan doesn't refit.
- Tapping a piece keeps the sheet at peek and swaps the tabs for a **piece bar**: name, size and status, then Turn, Duplicate, Delete, Edit (opens half) and Done.
- Placing a piece from the sheet drops the sheet to peek so you see where it landed.
- Walk mode: the sheet goes to peek.

**From 768 px: side panel** (320 px, 360 px from 1100 px), so the unfolded Duo always gets plan and panel side by side. Same piece bar on top of the panel.

**Toolbar:** one row at every width: Plan / 3D / Walk, then Measure and Undo as icon buttons, save status. No room name (the app bar has it), area in the Room tab.

**Tabs:** Furnish (my furniture, generic pieces, in the room) · Layouts · Check · Room (doors, view options, shape, settings).

**Hints:** one line, the first time a mode is used (localStorage), not over the room's centre. Measure and shape editing always show theirs.

**Look:** the app's tokens only. Blue for primary, chosen and selected; bordered surfaces; `text-sm` / `text-xs`; `text-base` in inputs (iOS zoom).

**Plan view drawing:** flat finishes and dark walls from the `--plan-*` tokens, like the floor overview. 3D and Walk keep their textures. Labels never overlap: lower-priority ones hide.

## Work split (parallel, one worktree each)

| Task | Owns |
|---|---|
| A. Scene | `src/web/planner/scene/controller.ts`, `roomMeshes.ts`, new label helper, its tests |
| B. Shell and Furnish | `RoomPlanner.tsx`, `PlanRoomPage.tsx`, new `ui/BottomSheet.tsx`, `ui/PieceBar.tsx`, `FurnishTab.tsx`, `PieceEditor.tsx`, `RoomTab.tsx`, `App.tsx`/`AppNav.tsx` where needed |
| C. Other panels | `shape/*`, `LayoutsSection.tsx`, `CheckTab.tsx`, `RoomSettings.tsx`, `thumbnail.ts`, `FurnitureManager.tsx`, `FloorOverview.tsx`, `FloorPlanSvg.tsx` |

Already done first, on the branch: `fields.tsx` in the app's colours, `IconBtn`, `Segmented`, and `setInsets` in the controller.
