/**
 * Debounced autosave without React: the latest value is saved `delay` ms after the last change, never while
 * held (a drag in progress), one save at a time. A save that reports a conflict stops autosaving until
 * `resume()` (the user picked "reload theirs" or "keep mine").
 */
export type SaveStatus = "idle" | "pending" | "saving" | "saved" | "error" | "conflict";

export type SaveResult = "saved" | "conflict";

export interface AutosaverOptions<T> {
  /** Saves a value; resolves "conflict" on a version conflict, rejects on other errors. */
  save: (value: T) => Promise<SaveResult>;
  delay?: number;
  onStatus?: (status: SaveStatus) => void;
  /** Injected timers (tests). */
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export class Autosaver<T> {
  private value: T | undefined;
  private dirty = false;
  private held = false;
  private inFlight: Promise<void> | null = null;
  private timer: unknown = null;
  /** Bumped by reset(): a save started before it no longer touches this saver's state. */
  private epoch = 0;
  /** After close(): no more timers; a change made while the last save runs is saved right after it. */
  private closed = false;
  private _status: SaveStatus = "idle";
  private readonly delay: number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;

  private readonly opts: AutosaverOptions<T>;

  constructor(opts: AutosaverOptions<T>) {
    this.opts = opts;
    this.delay = opts.delay ?? 1000;
    this.setTimer = opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = opts.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  }

  get status(): SaveStatus {
    return this._status;
  }

  /** True while a change hasn't been saved yet. */
  get hasUnsaved(): boolean {
    return this.dirty || this.inFlight != null;
  }

  private set(status: SaveStatus) {
    if (status === this._status) return;
    this._status = status;
    this.opts.onStatus?.(status);
  }

  /** A new value to save; restarts the delay. */
  change(value: T): void {
    this.value = value;
    this.dirty = true;
    if (this._status === "conflict") return;
    this.set("pending");
    this.schedule();
  }

  /** Hold saving (a drag started) or release it (the drag ended: the delay starts again). */
  hold(held: boolean): void {
    this.held = held;
    if (held) this.unschedule();
    else if (this.dirty && this._status !== "conflict") this.schedule();
  }

  private unschedule() {
    if (this.timer != null) this.clearTimer(this.timer);
    this.timer = null;
  }

  private schedule() {
    this.unschedule();
    if (this.held) return;
    if (this.closed) {
      void this.run();
      return;
    }
    this.timer = this.setTimer(() => {
      this.timer = null;
      void this.run();
    }, this.delay);
  }

  private async run(): Promise<void> {
    if (!this.dirty || this.held || this._status === "conflict") return;
    if (this.inFlight) {
      // Save again once the current save is done.
      await this.inFlight;
      return this.run();
    }
    const value = this.value as T;
    const epoch = this.epoch;
    this.dirty = false;
    this.set("saving");
    let done!: () => void;
    const inFlight = new Promise<void>((r) => (done = r));
    this.inFlight = inFlight;
    try {
      const r = await this.opts.save(value);
      if (epoch !== this.epoch) return;
      if (r === "conflict") {
        this.dirty = true;
        this.set("conflict");
      } else if (this.dirty) {
        this.set("pending");
        this.schedule();
      } else this.set("saved");
    } catch {
      if (epoch !== this.epoch) return;
      this.dirty = true;
      this.set("error");
    } finally {
      if (this.inFlight === inFlight) this.inFlight = null;
      done();
    }
  }

  /** Saves a pending change right away (before switching layouts or leaving). */
  async flush(): Promise<void> {
    this.unschedule();
    if (this.inFlight) await this.inFlight;
    if (this.dirty && !this.held) await this.run();
  }

  /** After a conflict or error: drop the unsaved value ("reload theirs") or keep it and save now ("keep mine"). */
  resume(keep: boolean): void {
    this.set(keep && this.dirty ? "pending" : "idle");
    if (!keep) this.dirty = false;
    if (keep && this.dirty) {
      this.unschedule();
      void this.run();
    }
  }

  /**
   * Forgets everything (the layout changed under us): the pending value, and the outcome of a save still in
   * flight (its result or error no longer changes the status). Returns the value that was waiting to be saved, if
   * any, and a promise for the end of the in-flight save, so the caller can still save it where it belongs.
   */
  reset(): { pending: T | undefined; settled: Promise<void> } {
    this.unschedule();
    const pending = this.dirty ? this.value : undefined;
    const settled = this.inFlight ?? Promise.resolve();
    this.epoch++;
    this.inFlight = null;
    this.dirty = false;
    this.value = undefined;
    this.set("idle");
    return { pending, settled };
  }

  /** The editor goes away: saves what is pending now (even mid-drag) and stops scheduling. */
  close(): Promise<void> {
    this.closed = true;
    this.held = false;
    return this.flush();
  }

  /** Undoes close(). */
  reopen(): void {
    this.closed = false;
  }

  dispose(): void {
    this.unschedule();
  }
}
