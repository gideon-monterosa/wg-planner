/** Which one-line hints were shown already (per browser). */
const KEY = "planner.hints";

function load(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export const hintSeen = (id: string): boolean => load().includes(id);

export function markHintSeen(id: string): void {
  const seen = load();
  if (seen.includes(id)) return;
  try {
    localStorage.setItem(KEY, JSON.stringify([...seen, id]));
  } catch {
    /* ignore */
  }
}
