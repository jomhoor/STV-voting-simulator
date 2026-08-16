import type {
  CountRow,
  OrderedRanking,
  TieMethod,
  TieResolution,
} from "./types";
import { votesEqual, votesGreater } from "./numeric";

export interface TieOutcome {
  chosen: number;
  resolution: TieResolution;
}

/**
 * Narrow `pool` to the members holding the extreme value of `valueOf`.
 * `want === "min"` keeps the smallest, `"max"` the largest.
 *
 * Comparison is tolerant: candidates equal to within floating-point rounding
 * stay in the pool together, so the tie passes down the cascade instead of
 * being settled by noise in the last bits.
 */
function extremes(
  pool: readonly number[],
  valueOf: (c: number) => number,
  want: "min" | "max"
): number[] {
  let best = valueOf(pool[0]);
  for (const c of pool) {
    const v = valueOf(c);
    if (want === "min" ? votesGreater(best, v) : votesGreater(v, best)) best = v;
  }
  return pool.filter((c) => votesEqual(valueOf(c), best));
}

/**
 * Break a tie between candidates, following the cascade used by the `vote`
 * package:
 *
 *   1. Forwards ("f") or Backwards ("b") tie-breaking over the count history.
 *   2. If that fails, the Ordered method (a pre-count ranking by preference
 *      counts).
 *   3. If that fails too, a random draw from the pre-declared seed.
 *
 * `history` is every count so far *including* the current one, in which the
 * candidates are by definition tied. For an elimination we want the candidate
 * who was weakest; for an election, the strongest.
 */
export function resolveTie(
  tied: readonly number[],
  purpose: "election" | "elimination",
  history: readonly CountRow[],
  ordered: OrderedRanking,
  method: TieMethod
): TieOutcome {
  const want = purpose === "elimination" ? "min" : "max";
  let pool = [...tied];

  // --- Step 1: forwards / backwards over the count history -----------------
  // Forwards compares the earliest count at which the tied candidates differ;
  // backwards compares the latest. We narrow progressively in that direction,
  // which reduces to the textbook rule for a two-way tie. Ordered-only mode
  // skips this step entirely.
  if (method !== "o") {
    const order =
      method === "f"
        ? history.map((_, i) => i)
        : history.map((_, i) => history.length - 1 - i);

    for (const idx of order) {
      if (pool.length === 1) break;
      pool = extremes(pool, (c) => history[idx].votes[c], want);
    }

    if (pool.length === 1) {
      return { chosen: pool[0], resolution: method };
    }
  }

  // --- Step 2: the Ordered method ------------------------------------------
  // Rank 1 is the weakest candidate, so elimination takes the minimum rank and
  // election takes the maximum.
  const byOrdered = extremes(pool, (c) => ordered.rank[c], want);
  const chosen = byOrdered[0];

  // --- Step 3: did it actually come down to the random draw? ---------------
  // The Ordered method assigns distinct ranks even to candidates it cannot
  // separate, by shuffling them. So the draw decided this tie exactly when
  // another still-tied candidate has an identical preference-count vector.
  const key = (c: number) => ordered.prefCounts[c].join(",");
  const chosenKey = key(chosen);
  const decidedByDraw = pool.some((c) => c !== chosen && key(c) === chosenKey);

  const suffix = decidedByDraw ? "os" : "o";
  return {
    chosen,
    resolution: (method === "o" ? suffix : method + suffix) as TieResolution,
  };
}
