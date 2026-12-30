import * as Y from 'yjs';
import { fromBase64, toBase64 } from './binary';

export interface OutboxEntry {
  id: number;
  update: Uint8Array;
  /** How many local edits (transactions) this entry holds; merged entries add up. */
  edits: number;
}

export interface SerializedOutbox {
  nextId: number;
  entries: Array<{ id: number; update: string; edits: number }>;
}

/**
 * Local changes the server has not acknowledged yet.
 *
 * This, and not the state vector, is how the app knows whether edits are
 * safe. A Yjs state vector only counts insertions: deleting a paragraph
 * leaves it unchanged, so "my state vector equals the server's" can be true
 * while a deletion is still unsent. Every local transaction lands here and
 * leaves only when the server acks the update that carried it, after the
 * server has durably stored it.
 *
 * Entries that are in flight (sent, ack pending) are never merged away, so
 * an ack can always find the ids it was sent with.
 */
export class Outbox {
  private readonly entries = new Map<number, OutboxEntry>();
  private readonly inFlight = new Set<number>();
  private nextId = 1;

  static fromJSON(data: SerializedOutbox | null): Outbox {
    const outbox = new Outbox();
    if (!data) return outbox;
    for (const e of data.entries) {
      outbox.entries.set(e.id, { id: e.id, update: fromBase64(e.update), edits: e.edits });
    }
    outbox.nextId = Math.max(data.nextId, ...data.entries.map(e => e.id + 1), 1);
    return outbox;
  }

  toJSON(): SerializedOutbox {
    return {
      nextId: this.nextId,
      entries: [...this.entries.values()].map(e => ({
        id: e.id,
        update: toBase64(e.update),
        edits: e.edits,
      })),
    };
  }

  add(update: Uint8Array): number {
    const id = this.nextId++;
    this.entries.set(id, { id, update, edits: 1 });
    return id;
  }

  get size(): number {
    return this.entries.size;
  }

  get isEmpty(): boolean {
    return this.entries.size === 0;
  }

  /** Local edits still waiting for the server. What the UI reports. */
  get pendingEdits(): number {
    let n = 0;
    for (const e of this.entries.values()) n += e.edits;
    return n;
  }

  ids(): number[] {
    return [...this.entries.keys()];
  }

  /** Entries not currently on the wire, merged into one update for sending. */
  takeUnsent(): { ids: number[]; update: Uint8Array } | null {
    const pending = [...this.entries.values()].filter(e => !this.inFlight.has(e.id));
    if (pending.length === 0) return null;
    for (const e of pending) this.inFlight.add(e.id);
    const update =
      pending.length === 1 ? pending[0].update : Y.mergeUpdates(pending.map(e => e.update));
    return { ids: pending.map(e => e.id), update };
  }

  /** Marks ids as being sent by some other path (e.g. the join handshake). */
  markInFlight(ids: number[]): void {
    for (const id of ids) if (this.entries.has(id)) this.inFlight.add(id);
  }

  /** The server durably stored these. */
  ack(ids: number[]): void {
    for (const id of ids) {
      this.entries.delete(id);
      this.inFlight.delete(id);
    }
  }

  /** The send failed or the connection dropped: everything becomes resendable. */
  releaseInFlight(ids?: number[]): void {
    if (!ids) this.inFlight.clear();
    else for (const id of ids) this.inFlight.delete(id);
  }

  /**
   * Folds idle entries into one so a long offline session doesn't grow
   * storage by one entry per keystroke. Yjs merges are lossless, so this
   * changes size, never content.
   */
  compact(): void {
    const idle = [...this.entries.values()].filter(e => !this.inFlight.has(e.id));
    if (idle.length < 2) return;
    const merged: OutboxEntry = {
      id: idle[idle.length - 1].id,
      update: Y.mergeUpdates(idle.map(e => e.update)),
      edits: idle.reduce((n, e) => n + e.edits, 0),
    };
    for (const e of idle) this.entries.delete(e.id);
    this.entries.set(merged.id, merged);
  }

  /** Drops everything (used when the user discards changes they can no longer save). */
  clear(): void {
    this.entries.clear();
    this.inFlight.clear();
  }
}
