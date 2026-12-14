/**
 * The selected piece's status lines, worded as in the Zimmer 1 artifact but naming the room's own fixtures
 * instead of Zimmer 1's post and counter.
 */
import type { Placement } from "../../../shared/plan.ts";
import { blocksFloor, isRail, type CheckResult, type RailEnd, type RoomContext } from "../geometry.ts";
import { cm } from "./units.ts";

export type StatusLevel = "ok" | "mid" | "bad";
export interface StatusLine {
  level: StatusLevel;
  text: string;
}

/** "a, b or c" / "a and b". */
export function joinWords(words: readonly string[], last: "or" | "and"): string {
  if (words.length <= 1) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} ${last} ${words[words.length - 1]}`;
}

/** Names of the room's floor-blocking fixtures, e.g. "the post", "the Wäscheabwurf counter" (at most three). */
export function obstacleNames(ctx: RoomContext): string[] {
  const names = [...new Set(ctx.fixtures.filter((f) => f.solid && blocksFloor(f)).map((f) => f.name))];
  // "Post" → "the post", but keep names like "Wäscheabwurf counter" or "TV" as they are.
  const lower = (n: string) => (/^[A-Z][a-z]/.test(n) && n.split(" ").length === 1 ? n.toLowerCase() : n);
  return names.slice(0, 3).map((n) => `the ${lower(n)}`);
}

export function statusLines(ctx: RoomContext, p: Placement, r: CheckResult): StatusLine[] {
  const out: StatusLine[] = [];
  const add = (level: StatusLevel, text: string) => out.push({ level, text });
  if (r.wall) {
    if (isRail(p)) add("bad", "The pipe itself runs into a wall or a fixed part (post, beam, curtain…)");
    else add("bad", `Runs into ${joinWords(["a wall", ...obstacleNames(ctx)], "or")}`);
  }
  if (r.tall) add("bad", `Too tall here: ceiling over it drops to ${r.ceil.toFixed(2)} m`);
  else add("ok", `Fits under the ceiling (lowest point above it ${r.ceil.toFixed(2)} m)`);
  if (r.doors.length) add("mid", `Blocks the ${r.doors.join(" and the ")}`);
  else {
    const open = ctx.doors.filter((d) => !d.closed).length;
    if (open > 0) add("ok", `Clear of ${open === 1 ? "the door swing in use" : open === 2 ? "both door swings" : "all door swings"}`);
  }
  if (r.overlap.length) add("mid", `Overlaps ${r.overlap.join(", ")}`);
  if (r.float) {
    add(
      "mid",
      p.kind === "crail"
        ? "An end has nothing to attach to (30 cm ahead, or 60 cm beside for an arm). Move the rail, change Rail length, or set that end to Auto."
        : "Not against a wall: wall-mounted pieces need a wall behind them (drag it to a wall, it snaps).",
    );
  }
  if (r.clothes) add("mid", "The hanging clothes (about 45 cm wide) would touch a wall or a fixed part here. The rail itself is fine.");
  return out;
}

/** The most important finding in two or three words, for the selected piece's bar. */
export function shortStatus(r: CheckResult): StatusLine {
  if (r.wall) return { level: "bad", text: "Hits a wall or fixture" };
  if (r.tall) return { level: "bad", text: "Too tall here" };
  if (r.doors.length) return { level: "mid", text: "Blocks a door" };
  if (r.overlap.length) return { level: "mid", text: "Overlaps" };
  if (r.float) return { level: "mid", text: "Needs a wall" };
  if (r.clothes) return { level: "mid", text: "Clothes touch a wall" };
  return { level: "ok", text: "Fits" };
}

/** One crail end in words: "straight into the wall (3 cm extension)", "arm back to the post (25 cm)", "foot on the floor". */
export function railEndText(e: RailEnd): string {
  const nm = (x: string | null) => (x === "wall" || !x ? "the wall" : `the ${x}`);
  if (e.mode === "wall") {
    return e.ok ? `straight into ${nm(e.aheadName)}${e.ahead > 0.005 ? ` (${cm(e.ahead)} cm extension)` : ""}` : "set to “into a wall”, but nothing within 30 cm ahead";
  }
  if (e.mode === "side") return e.ok ? `arm back to ${nm(e.sideName)} (${cm(e.side)} cm)` : "set to “arm”, but no wall within 60 cm beside it";
  return `foot on ${e.surfaceName ? `the ${e.surfaceName} (${cm(e.surfaceZ)} cm)` : "the floor"}`;
}
