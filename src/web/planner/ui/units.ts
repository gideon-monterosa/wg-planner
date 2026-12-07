/**
 * Unit conversions for the planner panels. Placements store metres and radians in floor coordinates; the editor
 * shows centimetres and degrees, with positions relative to the room's bounds origin (its north-west corner).
 */

/** Metres → whole centimetres. */
export const cm = (m: number): number => Math.round(m * 100);

/** A centimetre input → metres, or null when it isn't a number. */
export function cmToM(input: string | number): number | null {
  const v = typeof input === "number" ? input : parseFloat(input.replace(",", "."));
  return Number.isFinite(v) ? v / 100 : null;
}

/** Radians → whole degrees in 0..359. */
export function radToDeg(rot: number): number {
  const d = Math.round((rot * 180) / Math.PI) % 360;
  return d < 0 ? d + 360 : d;
}

/** Degrees (any value) → radians in [0, 2π). */
export function degToRad(deg: number): number {
  return ((((deg % 360) + 360) % 360) * Math.PI) / 180;
}

/** A floor coordinate → centimetres from the room origin (x from the west edge, y from the north edge). */
export const toRoomCm = (v: number, origin: number): number => cm(v - origin);

/** Centimetres from the room origin → a floor coordinate (metres, millimetre precision), or null. */
export function fromRoomCm(input: string | number, origin: number): number | null {
  const m = cmToM(input);
  return m == null ? null : Math.round((origin + m) * 1000) / 1000;
}

/** Turns a piece by 90° (the artifact: `(rot + π/2) % 2π`). */
export const turn90 = (rot: number): number => (rot + Math.PI / 2) % (2 * Math.PI);

/** Area in m² with one decimal. */
export const m2 = (a: number): string => `${a.toFixed(1)} m²`;
