/**
 * Core types for the STV engine.
 *
 * Ballot representation follows the `vote` R package (Raftery, Sevcikova &
 * Silverman 2021): a ballot matrix of N rows (voters) x M columns (candidates),
 * where cell [i][j] is voter i's preference rank for candidate j. Rank 1 is the
 * voter's first preference; 0 means "no preference expressed".
 */

/** A ballot matrix: `ballots[voter][candidate] = rank` (1-based rank, 0 = unranked). */
export type Ballots = number[][];

/** A group of candidates eligible for a block of reserved seats. */
export interface Group {
  id: string;
  name: string;
  /** Indices into the candidate array. Groups are assumed disjoint. */
  members: number[];
  /**
   * Minimum number of seats this group must win. The group may win *more* than
   * this if its candidates earn them; the constraint is a floor, not a quota.
   */
  minSeats: number;
}

/**
 * Which tie-breaking family to try first, before falling back to Ordered.
 * `"o"` skips that first step and uses the Ordered method alone — not offered
 * by the reference package, but useful when an organisation wants to adopt a
 * single stated rule rather than a cascade.
 */
export type TieMethod = "f" | "b" | "o";

/**
 * How a particular tie was ultimately resolved. Mirrors the labels the `vote`
 * package prints in its "Tie-breaks" output row.
 *
 * - `f` / `b`   : forwards / backwards tie-breaking alone settled it
 * - `fo` / `bo` : forwards / backwards failed, the Ordered method settled it
 * - `fos`/`bos` : Ordered also failed, a seeded random draw settled it
 * - `o` / `os`  : Ordered-only mode — Ordered settled it, or the draw did
 */
export type TieResolution =
  | "f"
  | "b"
  | "fo"
  | "bo"
  | "fos"
  | "bos"
  | "o"
  | "os";

export interface TieEvent {
  /** 1-based count number at which the tie arose. */
  count: number;
  /** Whether the tie was for election or for elimination. */
  purpose: "election" | "elimination";
  /** Candidate indices that were tied. */
  tied: number[];
  /** The candidate index chosen. */
  chosen: number;
  /** How it was resolved. */
  resolution: TieResolution;
}

/** A constraint that bound at a given count, forcing a non-obvious choice. */
export interface ConstraintEvent {
  count: number;
  kind:
    | "election-blocked"
    | "elimination-restricted-to-unelectable"
    | "elimination-protected";
  /** Candidate indices affected. */
  candidates: number[];
  message: string;
}

export interface CountRow {
  /** 1-based count number. */
  count: number;
  /** Quota in force at this count. */
  quota: number;
  /** Weighted first-preference total per candidate at this count. */
  votes: number[];
  /**
   * What moved when leaving this count for the next: the departing candidate
   * shows their outflow (negative), everyone else their inflow. All zeros on
   * the final count.
   */
  transfers: number[];
  /** Candidate elected at this count, if any. */
  elected: number | null;
  /** Candidate eliminated at this count, if any. */
  eliminated: number | null;
  /** Total live (non-exhausted) vote at this count. */
  totalLive: number;
}

export interface StvOptions {
  /** Number of seats to fill. */
  nseats: number;
  /** Value added to the quota. The package default is 0.001. */
  eps?: number;
  /** Tie-breaking family tried first. Default "f" (forwards). */
  ties?: TieMethod;
  /** Keep the quota fixed at its count-1 value instead of letting it decline. */
  constantQuota?: boolean;
  /**
   * Use a Hare quota (total/seats) instead of Droop (total/(seats+1)).
   *
   * Note that `eps` is still added, matching the reference package: a true Hare
   * quota requires setting `eps` to 0 as well.
   */
  quotaHare?: boolean;
  /**
   * Candidates withdrawn after nomination. They leave the count before it
   * starts: their preferences are struck from every ballot and the preferences
   * behind them close up, so a ballot reading 1:A 2:W 3:B counts as 1:A 2:B.
   *
   * This is a real event in a real election, and doing it any other way gets it
   * wrong. Leaving a withdrawn candidate in the count lets them absorb votes
   * and be eliminated on their own account, which changes the transfer order;
   * striking their preferences without closing up the ranks leaves a gap that
   * makes the ballot invalid.
   */
  withdrawn?: number[];
  /** Groups with reserved-seat minimums. Assumed disjoint. */
  groups?: Group[];
  /** Seed for the final random fallback in tie-breaking. Fixed before voting. */
  seed?: number;
  /**
   * Accept a malformed ballot up to its last good preference rather than
   * rejecting it outright, so 1,2,3,4,4,6 counts as 1,2,3.
   */
  invalidPartial?: boolean;
  /**
   * Reproduce a short-circuit present in the reference R implementation but
   * absent from the published algorithm: once no unmarked candidate remains in
   * play (or the marked candidates left are no more than the reserved seats
   * still to fill), the leading marked candidate is elected **regardless of the
   * quota**.
   *
   * Off by default. The published Algorithm 1 never elects below quota, and in
   * this engine every candidate normally belongs to a group, which would make
   * the "no unmarked candidates" test true from the first count and collapse
   * the count into a plurality. Exists so the differential test can show that
   * this rule alone accounts for the reserved-seat divergences.
   */
  referenceGroupShortcut?: boolean;
}

export interface StvResult {
  candidates: string[];
  /** Elected candidate indices, in the order they were elected. */
  elected: number[];
  /** Eliminated candidate indices, in the order they were eliminated. */
  eliminated: number[];
  /** Candidates withdrawn before the count, who could neither win nor lose. */
  withdrawn: number[];
  /** Ballots left with no preferences at all once the withdrawn were struck. */
  emptiedByWithdrawal: number;
  /** Full count-by-count history. */
  counts: CountRow[];
  /** Every tie that had to be broken. */
  ties: TieEvent[];
  /** Every point where a reserved-seat constraint changed the outcome. */
  constraints: ConstraintEvent[];
  /**
   * The Ordered tie-break ranking, computed from the ballots *before* the count
   * begins. Rank 1 = first to be eliminated under the Ordered method.
   */
  orderedRanking: OrderedRanking;
  /** Seats won per group id. */
  seatsByGroup: Record<string, number>;
  quotaAtStart: number;
  /** Number of ballots actually counted. */
  validBallots: number;
  /** Ballots rejected before counting, with the reason for each. */
  invalidBallots: InvalidBallot[];
  /** Ballots truncated to their valid prefix under `invalidPartial`. */
  correctedBallots: CorrectedBallot[];
  /** Which preference ranks the count actually spent. */
  rankEffect: RankEffect;
}

/**
 * Where the electorate's voting power was actually spent.
 *
 * A ballot ranks many candidates but only part of it ever does work: the weight
 * that stays with a candidate at the moment they reach quota is what elected
 * them. Attributing that weight to the rank the voter originally wrote answers
 * a question the count otherwise hides — how deep into a ballot the decision
 * really went. A field that asks for thirty preferences and spends three is
 * asking for work it does not use.
 */
export interface RankEffect {
  /** `usedAtRank[r]` = ballot weight that elected someone at preference r+1. */
  usedAtRank: number[];
  /**
   * Weight that elected nobody — ballots exhausted before the seats were
   * filled, plus the remainder left over once the last seat was won.
   */
  neverUsed: number;
  /** Total weight in play, equal to the number of valid ballots. */
  total: number;
}

export interface InvalidBallot {
  index: number;
  reason: string;
}

export interface CorrectedBallot {
  index: number;
  from: number[];
  to: number[];
}

export interface OrderedRanking {
  /** `rank[candidate]` = 1-based rank; 1 is eliminated first (weakest). */
  rank: number[];
  /** `sampled[candidate]` = true if a random draw was needed to place them. */
  sampled: boolean[];
  /** `prefCounts[candidate][p]` = number of ballots giving candidate preference p+1. */
  prefCounts: number[][];
}
