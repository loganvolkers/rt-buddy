import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, concatBytes, hexToBytes, utf8ToBytes } from '../bytes';
import type { HttpFetch } from './client';
import { Timestamp } from './timestamp';

/**
 * An in-memory stand-in for OpenTimestamps calendars, for tests and offline
 * demos. It speaks the real wire format. mine() plays the part of Bitcoin:
 * it commits every pending digest under one merkle root at a new "block".
 */
export class FakeCalendarNetwork {
  private counter = 0;
  private height: number;
  private pending = new Map<string, string>(); // commitment hex -> calendar url
  private upgrades = new Map<string, Uint8Array>(); // commitment hex -> serialized timestamp
  /** Block height -> merkle root in explorer byte order. */
  readonly blocks = new Map<number, string>();
  readonly requests: { method: string; url: string; body?: Uint8Array }[] = [];
  /** Calendars listed here answer with HTTP 503. */
  readonly down = new Set<string>();

  constructor(
    readonly urls: string[],
    startHeight = 900_000,
  ) {
    this.height = startHeight;
  }

  readonly fetch: HttpFetch = async (url, init) => {
    this.requests.push({ method: init.method, url, ...(init.body ? { body: init.body } : {}) });
    const cal = this.urls.find((u) => url.startsWith(`${u}/`));
    const reply = (status: number, body: Uint8Array = new Uint8Array()) => ({
      status,
      arrayBuffer: async () => body.slice().buffer as ArrayBuffer,
    });
    if (!cal) throw new Error(`fake calendar: no route for ${url}`);
    if (this.down.has(cal)) return reply(503);
    const path = url.slice(cal.length);
    if (init.method === 'POST' && path === '/digest') {
      const digest = init.body!;
      const t = new Timestamp(Uint8Array.from(digest));
      const counter = new Uint8Array(8);
      new DataView(counter.buffer).setBigUint64(0, BigInt(++this.counter));
      const commitment = t.add({ name: 'append', arg: counter }).add({ name: 'sha256' });
      commitment.addAttestation({ type: 'pending', uri: cal });
      this.pending.set(bytesToHex(commitment.msg), cal);
      return reply(200, t.toBytes());
    }
    const m = /^\/timestamp\/([0-9a-f]+)$/.exec(path);
    if (init.method === 'GET' && m) {
      const up = this.upgrades.get(m[1]!);
      return up ? reply(200, up) : reply(404, utf8ToBytes('Pending confirmation in Bitcoin blockchain'));
    }
    return reply(404);
  };

  /** Put every pending commitment into a new fake block. Returns the block height. */
  mine(): number {
    const leaves = [...this.pending.keys()];
    if (leaves.length === 0) return this.height;
    this.height += 1;
    const nodes = leaves.map((hex) => ({ stamp: new Timestamp(hexToBytes(hex)), tips: [] as Timestamp[] }));
    for (const n of nodes) n.tips.push(n.stamp);
    // Pairwise merkle tree, carrying each leaf's current tip upward.
    let level = nodes.map((n) => ({ msg: n.stamp.msg, members: [n] }));
    while (level.length > 1) {
      const next: typeof level = [];
      for (let i = 0; i < level.length; i += 2) {
        const left = level[i]!;
        const right = level[i + 1] ?? left;
        const parentMsg = sha256(concatBytes(left.msg, right.msg));
        for (const leaf of left.members) {
          const tip = leaf.tips[leaf.tips.length - 1]!;
          leaf.tips.push(tip.add({ name: 'append', arg: right.msg }).add({ name: 'sha256' }));
        }
        if (right !== left) {
          for (const leaf of right.members) {
            const tip = leaf.tips[leaf.tips.length - 1]!;
            leaf.tips.push(tip.add({ name: 'prepend', arg: left.msg }).add({ name: 'sha256' }));
          }
        }
        next.push({ msg: parentMsg, members: right === left ? left.members : [...left.members, ...right.members] });
      }
      level = next;
    }
    const root = level[0]!.msg;
    for (const n of nodes) {
      n.tips[n.tips.length - 1]!.addAttestation({ type: 'bitcoin', height: this.height });
      this.upgrades.set(bytesToHex(n.stamp.msg), n.stamp.toBytes());
    }
    this.blocks.set(this.height, bytesToHex(Uint8Array.from(root).reverse()));
    this.pending.clear();
    return this.height;
  }
}
