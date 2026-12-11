import { useEffect, useState } from "react";
import type { Placement } from "../../../shared/plan.ts";
import { designCheck, type DesignCheckItem } from "../designCheck.ts";
import type { RoomContext } from "../geometry.ts";

/**
 * Runs the design check `delay` ms after the layout (placements; doors through ctx) last changed. Null until the
 * first run. A run takes a few milliseconds; the delay keeps it off the typing and nudging path.
 */
export function useDesignCheck(ctx: RoomContext, placements: readonly Placement[], delay: number): DesignCheckItem[] | null {
  const [items, setItems] = useState<DesignCheckItem[] | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setItems(designCheck(ctx, placements)), delay);
    return () => clearTimeout(t);
  }, [ctx, placements, delay]);
  return items;
}
