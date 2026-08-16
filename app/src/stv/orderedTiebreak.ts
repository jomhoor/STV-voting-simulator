import type { Ballots, OrderedRanking } from "./types";
import { Rng } from "./rng";

/**
 * Preference-count matrix: `out[candidate][p]` is the number of ballots that
 * gave `candidate` preference level `p + 1`.
 *
 * This is the `ordered.preferences()` function of the `vote` package.
 */
export function orderedPreferences(
  ballots: Ballots,
  ncandidates: number
): number[][] {
  const counts: number[][] = Array.from({ length: ncandidates }, () =>
    new Array<number>(ncandidates).fill(0)
  );
  for (const ballot of ballots) {
    for (let c = 0; c < ncandidates; c++) {
      const rank = ballot[c];
      // Rank 0 means no preference expressed; ranks beyond the candidate count
      // cannot occur on a well-formed ballot but are ignored defensively.
      if (rank >= 1 && rank <= ncandidates) counts[c][rank - 1]++;
    }
  }
  return counts;
}

/**
 * The Ordered tie-breaking method.
 *
 * Candidates are ordered by their number of first preferences. Ties are
 * resolved by comparing second preferences, then third, and so on. Any tie
 * still unresolved after the last preference level is settled by a random draw
 * with equal probabilities.
 *
 * Crucially this ordering is derived from the ballots and computed **once,
 * before the count begins** — it does not shift as candidates are elected or
 * eliminated. That is what makes it publishable as a pre-declared tie-break
 * rule alongside the seed.
 *
 * The returned rank is the *elimination* order: rank 1 is the weakest candidate
 * and is eliminated first. When the Ordered method is used to choose whom to
 * elect, the order is reversed (highest rank wins).
 *
 * This is the `ordered.tiebreak()` function of the `vote` package.
 */
export function orderedTiebreak(
  ballots: Ballots,
  ncandidates: number,
  seed: number
): OrderedRanking {
  const prefCounts = orderedPreferences(ballots, ncandidates);
  const rng = new Rng(seed);

  const all = Array.from({ length: ncandidates }, (_, i) => i);

  // Group candidates whose preference vectors are identical at every level;
  // those are the ones the Ordered method genuinely cannot separate.
  const keyOf = (c: number) => prefCounts[c].join(",");
  const classes = new Map<string, number[]>();
  for (const c of all) {
    const key = keyOf(c);
    const bucket = classes.get(key);
    if (bucket) bucket.push(c);
    else classes.set(key, [c]);
  }

  // Sort the equivalence classes lexicographically by preference vector,
  // ascending: fewest first preferences first, so weakest gets rank 1.
  const sortedClasses = [...classes.values()].sort((a, b) => {
    const va = prefCounts[a[0]];
    const vb = prefCounts[b[0]];
    for (let p = 0; p < ncandidates; p++) {
      if (va[p] !== vb[p]) return va[p] - vb[p];
    }
    return 0;
  });

  const rank = new Array<number>(ncandidates).fill(0);
  const sampled = new Array<boolean>(ncandidates).fill(false);

  let position = 1;
  for (const cls of sortedClasses) {
    // A class of one is fully determined by the preference counts. A larger
    // class is a genuine tie and needs the random draw.
    const ordered = cls.length === 1 ? cls : rng.shuffle(cls);
    for (const c of ordered) {
      if (cls.length > 1) sampled[c] = true;
      rank[c] = position++;
    }
  }

  return { rank, sampled, prefCounts };
}
