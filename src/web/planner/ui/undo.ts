/** A bounded undo stack of snapshots (the artifact keeps the last 60 placement lists). */
export class UndoStack<T> {
  private items: T[] = [];
  readonly limit: number;
  constructor(limit = 60) {
    this.limit = limit;
  }

  /** Remembers the state before a change. The oldest entry falls off past the limit. */
  push(snapshot: T): void {
    this.items.push(snapshot);
    if (this.items.length > this.limit) this.items.shift();
  }

  /** The state to go back to, or undefined when there is nothing to undo. */
  pop(): T | undefined {
    return this.items.pop();
  }

  clear(): void {
    this.items = [];
  }

  get size(): number {
    return this.items.length;
  }

  get canUndo(): boolean {
    return this.items.length > 0;
  }
}
