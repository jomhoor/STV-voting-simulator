/**
 * Deterministic seeded RNG.
 *
 * The whole point of fixing the seed is that the tie-breaking rule can be
 * published *before* ballots are cast: given the same ballots and the same
 * seed, every tie resolves the same way, and anyone can re-run the count and
 * reproduce it exactly.
 */
export class Rng {
  private state: number;

  constructor(seed: number) {
    // Avoid the degenerate zero state.
    this.state = (seed >>> 0) || 0x9e3779b9;
  }

  /** mulberry32 — small, fast, and good enough for tie-breaking draws. */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Uniform integer in [0, n). */
  int(n: number): number {
    return Math.floor(this.next() * n);
  }

  /** Fisher-Yates shuffle, returning a new array. */
  shuffle<T>(items: readonly T[]): T[] {
    const out = items.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }
}
