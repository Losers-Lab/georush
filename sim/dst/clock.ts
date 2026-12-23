/**
 * Deterministic virtual clock and priority-queue event scheduler for DST & DTU.
 * Ties at identical timestamps break strictly by monotonically increasing seq.
 */

export type ScheduledEvent<T = unknown> = {
  id: string;
  atMs: number;
  seq: number;
  payload: T;
};

export class VirtualClock<T = unknown> {
  private currentMs: number;
  private nextSeq = 1;
  private queue: ScheduledEvent<T>[] = [];
  private activeIds = new Map<string, ScheduledEvent<T>>();

  constructor(initialMs = 1_700_000_000_000) {
    this.currentMs = initialMs;
  }

  get nowMs(): number {
    return this.currentMs;
  }

  get size(): number {
    return this.queue.length;
  }

  now(): number {
    return this.currentMs;
  }

  advanceTo(atMs: number): void {
    if (atMs > this.currentMs) {
      this.currentMs = atMs;
    }
  }

  advanceBy(deltaMs: number): void {
    if (deltaMs > 0) {
      this.currentMs += deltaMs;
    }
  }

  /**
   * Schedules (or replaces) an event keyed by `id`.
   * When `soonestOnly` is true, keeps an existing event if it fires earlier.
   */
  schedule(id: string, atMs: number, payload: T, soonestOnly = false): void {
    const existing = this.activeIds.get(id);
    if (existing) {
      if (soonestOnly && existing.atMs <= atMs) {
        return;
      }
      this.cancel(id);
    }
    const event: ScheduledEvent<T> = {
      id,
      atMs: Math.max(this.currentMs, atMs),
      seq: this.nextSeq++,
      payload,
    };
    this.activeIds.set(id, event);
    this.queue.push(event);
    this.queue.sort((a, b) => a.atMs - b.atMs || a.seq - b.seq);
  }

  /** Schedules an anonymous event (allows multiple concurrent messages). */
  enqueue(atMs: number, payload: T, idPrefix = "msg"): string {
    const seq = this.nextSeq++;
    const id = `${idPrefix}:${seq}`;
    const event: ScheduledEvent<T> = {
      id,
      atMs: Math.max(this.currentMs, atMs),
      seq,
      payload,
    };
    this.activeIds.set(id, event);
    this.queue.push(event);
    this.queue.sort((a, b) => a.atMs - b.atMs || a.seq - b.seq);
    return id;
  }

  cancel(id: string): boolean {
    const existing = this.activeIds.get(id);
    if (!existing) {
      return false;
    }
    this.activeIds.delete(id);
    const idx = this.queue.indexOf(existing);
    if (idx !== -1) {
      this.queue.splice(idx, 1);
    }
    return true;
  }

  has(id: string): boolean {
    return this.activeIds.has(id);
  }

  getScheduledAt(id: string): number | null {
    return this.activeIds.get(id)?.atMs ?? null;
  }

  peek(): ScheduledEvent<T> | null {
    return this.queue[0] ?? null;
  }

  next(): ScheduledEvent<T> | null {
    const event = this.queue.shift() ?? null;
    if (!event) {
      return null;
    }
    this.activeIds.delete(event.id);
    if (event.atMs > this.currentMs) {
      this.currentMs = event.atMs;
    }
    return event;
  }

  drainDue(): ScheduledEvent<T>[] {
    const due: ScheduledEvent<T>[] = [];
    while (this.queue.length > 0 && this.queue[0]!.atMs <= this.currentMs) {
      const event = this.queue.shift()!;
      this.activeIds.delete(event.id);
      due.push(event);
    }
    return due;
  }

  snapshotIds(): string[] {
    return [...this.activeIds.keys()].sort();
  }

  clear(): void {
    this.queue = [];
    this.activeIds.clear();
  }
}
