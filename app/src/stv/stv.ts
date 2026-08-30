import type {
  Ballots,
  ConstraintEvent,
  CountRow,
  Group,
  StvOptions,
  StvResult,
  TieEvent,
} from "./types";
import { orderedTiebreak } from "./orderedTiebreak";
import { resolveTie } from "./tiebreak";
import { prepareBallots } from "./ballots";
import { votesAtLeast, votesEqual, votesGreater } from "./numeric";

/**
 * Single Transferable Vote with reserved seats.
 *
 * The count follows Algorithm 1 of Raftery, Sevcikova & Silverman (2021), "The
 * vote Package: Single Transferable Vote and Other Electoral Systems in R",
 * R Journal 13/2. The reserved-seats rule is that paper's Section 2.3.5,
 * generalized from one marked group to any number of disjoint groups — the
 * extension the authors describe as possible but leave unimplemented.
 */
export function stv(
  inputBallots: Ballots,
  candidateNames: string[],
  options: StvOptions
): StvResult {
  // Copied so a later mutation by the caller cannot alter a returned result.
  const candidates = candidateNames.slice();
  const M = candidates.length;
  const {
    nseats,
    eps = 0.001,
    ties: tieMethod = "f",
    constantQuota = false,
    quotaHare = false,
    withdrawn: withdrawnInput = [],
    groups = [],
    seed = 1234,
    invalidPartial = false,
    referenceGroupShortcut = false,
  } = options;

  const withdrawn = [...new Set(withdrawnInput)].sort((a, b) => a - b);
  for (const c of withdrawn) {
    if (!Number.isInteger(c) || c < 0 || c >= M) {
      throw new Error(`Withdrawn candidate index ${c} is out of range.`);
    }
  }
  const standing = M - withdrawn.length;
  if (nseats < 1 || nseats > standing) {
    throw new Error(
      withdrawn.length
        ? `nseats must be between 1 and ${standing} once ${withdrawn.length} withdrawn candidates are removed, got ${nseats}`
        : `nseats must be between 1 and ${M}, got ${nseats}`
    );
  }
  assertDisjoint(groups, M);
  const totalReserved = groups.reduce((s, g) => s + g.minSeats, 0);
  if (totalReserved > nseats) {
    throw new Error(
      `Reserved seats (${totalReserved}) exceed available seats (${nseats}).`
    );
  }
  const isWithdrawn = new Set(withdrawn);
  const standingIn = (g: Group) =>
    g.members.filter((c) => !isWithdrawn.has(c)).length;
  for (const g of groups) {
    if (g.minSeats > standingIn(g)) {
      throw new Error(
        isWithdrawn.size
          ? `Group "${g.name}" reserves ${g.minSeats} seats but has only ${standingIn(
              g
            )} candidates still standing.`
          : `Group "${g.name}" reserves ${g.minSeats} seats but has only ${g.members.length} candidates.`
      );
    }
  }

  // groupOf[c] = index into `groups`, or -1 for candidates in no group.
  const groupOf = new Array<number>(M).fill(-1);
  groups.forEach((g, gi) => g.members.forEach((c) => (groupOf[c] = gi)));

  // Reject or repair malformed ballots before anything is counted, so a bad
  // row is reported rather than silently miscounted.
  const audit = prepareBallots(inputBallots, M, { invalidPartial });
  const ballots = audit.valid;
  if (ballots.length === 0) {
    throw new Error(
      `No valid ballots to count (${audit.invalid.length} rejected).`
    );
  }

  // The rank each candidate held on each ballot as it was cast, kept before
  // withdrawal renumbers anything. Used only to report which preferences the
  // count actually spent.
  const castRank = ballots.map((row) => row.slice());
  const usedAtRank = new Array<number>(M).fill(0);

  // A withdrawal happens before the count, not during it: strike the candidate
  // from every ballot and close the ranks up behind them, so the ballot reads
  // as though they had never stood. Everything downstream — the quota, the
  // Ordered ranking, the transfers — is then derived from what voters actually
  // still have a say over.
  let emptiedByWithdrawal = 0;
  if (withdrawn.length) {
    for (const row of ballots) {
      const had = row.some((r) => r > 0);
      for (const c of withdrawn) {
        const rank = row[c];
        if (rank === 0) continue;
        for (let j = 0; j < M; j++) if (row[j] > rank) row[j]--;
        row[c] = 0;
      }
      if (had && !row.some((r) => r > 0)) emptiedByWithdrawal++;
    }
    if (emptiedByWithdrawal === ballots.length) {
      throw new Error(
        "Every ballot ranked only withdrawn candidates; there is nothing left to count."
      );
    }
  }

  // The Ordered tie-break ranking is derived from the ballots once, up front.
  const ordered = orderedTiebreak(ballots, M, seed);

  // --- mutable count state -------------------------------------------------
  const Y = ballots.map((row) => row.slice()); // remaining preferences
  const w = new Array<number>(ballots.length).fill(1); // ballot weights
  const hopeful = new Set<number>(
    Array.from({ length: M }, (_, i) => i).filter((i) => !isWithdrawn.has(i))
  );
  const elected: number[] = [];
  const eliminated: number[] = [];
  const counts: CountRow[] = [];
  const tieEvents: TieEvent[] = [];
  const constraints: ConstraintEvent[] = [];

  const electedInGroup = new Array<number>(groups.length).fill(0);
  const hopefulInGroup = groups.map(standingIn);

  let seatsLeft = nseats;
  let quotaAtStart = 0;
  // Records what left each count, so transfers can be computed afterwards.
  const removals: { candidate: number; retained: number }[] = [];

  const maxCounts = M + nseats + 5; // safety net against a non-terminating loop
  let c = 0;

  while (seatsLeft > 0 && hopeful.size > 0 && c < maxCounts) {
    c++;

    // --- weighted first preferences (Algorithm 1, lines 11-12) -------------
    const votes = new Array<number>(M).fill(0);
    for (let i = 0; i < Y.length; i++) {
      const row = Y[i];
      for (let j = 0; j < M; j++) {
        if (row[j] === 1) {
          votes[j] += w[i];
          break; // exactly one first preference per ballot
        }
      }
    }
    const totalLive = votes.reduce((s, v) => s + v, 0);

    // --- quota (Algorithm 1, line 13) --------------------------------------
    // By default the quota declines across counts as ballots exhaust, which is
    // what lets the final seats be filled on a genuine quota.
    let quota = quotaHare
      ? totalLive / seatsLeft + eps
      : totalLive / (seatsLeft + 1) + eps;
    if (c === 1) quotaAtStart = quota;
    if (constantQuota) quota = quotaAtStart;

    const hopefuls = [...hopeful];

    // --- reserved-seat feasibility ----------------------------------------
    // deficit[g] is how many more seats group g must still win to meet its
    // floor; `free` is the seats not already spoken for by some floor.
    const deficit = groups.map((g, gi) =>
      Math.max(0, g.minSeats - electedInGroup[gi])
    );
    const totalDeficit = deficit.reduce((s, d) => s + d, 0);
    const free = seatsLeft - totalDeficit;

    // A candidate can take a seat if their own group still needs one, or if
    // there is a seat left over after every floor is provided for.
    const canElect = (cand: number): boolean => {
      const g = groupOf[cand];
      if (g === -1) return free > 0;
      return deficit[g] > 0 || free > 0;
    };
    // A candidate can be dropped only if their group would still have enough
    // candidates left in play to meet its floor.
    const canEliminate = (cand: number): boolean => {
      const g = groupOf[cand];
      if (g === -1) return true;
      return hopefulInGroup[g] - 1 >= deficit[g];
    };

    const electable = hopefuls.filter(canElect);

    // Reference-compatibility only: the R implementation elects the leading
    // marked candidate without regard to the quota once the unmarked field is
    // exhausted, or once the marked candidates left are no more than the
    // reserved seats still to fill. See `referenceGroupShortcut`.
    const marked = (cand: number) => {
      const g = groupOf[cand];
      return g !== -1 && groups[g].minSeats > 0;
    };
    let shortcutLeaders: number[] = [];
    if (referenceGroupShortcut && groups.some((g) => g.minSeats > 0)) {
      const markedHopefuls = hopefuls.filter(marked);
      const unmarkedHopefuls = hopefuls.filter((j) => !marked(j));
      if (
        markedHopefuls.length > 0 &&
        (markedHopefuls.length <= totalDeficit || unmarkedHopefuls.length === 0)
      ) {
        const best = Math.max(...hopefuls.map((j) => votes[j]));
        const atBest = hopefuls.filter((j) => votesEqual(votes[j], best));
        if (atBest.some(marked)) {
          shortcutLeaders =
            markedHopefuls.length <= totalDeficit
              ? atBest.filter(marked)
              : atBest;
        }
      }
    }
    // When only as many candidates remain as there are seats, the outcome is
    // already forced; electing them completes the count without a stalemate.
    const forced = hopeful.size <= seatsLeft;

    // A seat is filled only when the candidate leading the *whole* field has
    // reached the quota and is allowed to take it. If the leader is barred
    // because every remaining seat is reserved for another group, the count
    // moves to an elimination rather than passing the seat down to the next
    // eligible candidate — matching both the published rule and the reference
    // implementation.
    const maxOverall = Math.max(...hopefuls.map((j) => votes[j]));
    const overallLeaders = hopefuls.filter((j) =>
      votesEqual(votes[j], maxOverall)
    );
    const electableLeaders = overallLeaders.filter(canElect);

    let chosen: number;
    let action: "elect" | "eliminate";

    if (
      shortcutLeaders.length > 0 ||
      (electableLeaders.length > 0 && votesAtLeast(maxOverall, quota)) ||
      (forced && electable.length > 0)
    ) {
      action = "elect";
      let leaders: number[];
      if (shortcutLeaders.length > 0) {
        leaders = shortcutLeaders;
      } else if (electableLeaders.length > 0) {
        leaders = electableLeaders;
      } else {
        // Only reachable via `forced`, where the remaining seats must go to
        // whoever is left regardless of the quota.
        const best = Math.max(...electable.map((j) => votes[j]));
        leaders = electable.filter((j) => votesEqual(votes[j], best));
      }
      chosen = pick(leaders, "election");

      // Note when a candidate who cleared the quota was passed over because
      // their group's share of the seats was already spent.
      const blocked = overallLeaders.filter(
        (j) => !canElect(j) && votesAtLeast(votes[j], quota)
      );
      if (blocked.length) {
        constraints.push({
          count: c,
          kind: "election-blocked",
          candidates: blocked,
          message: `${list(blocked, candidates)} reached the quota but ${
            blocked.length > 1 ? "their groups have" : "their group has"
          } no seats left once every reserved minimum is provided for.`,
        });
      }
    } else {
      action = "eliminate";
      const droppable = hopefuls.filter(canEliminate);

      // Only report protection that actually mattered: a protected candidate
      // who was on the lowest vote and would otherwise have gone out now.
      const protectedCands = hopefuls.filter((j) => !canEliminate(j));
      if (protectedCands.length > 0) {
        const lowestOverall = Math.min(...hopefuls.map((j) => votes[j]));
        const atRisk = protectedCands.filter((j) =>
          votesEqual(votes[j], lowestOverall)
        );
        if (atRisk.length > 0) {
          constraints.push({
            count: c,
            kind: "elimination-protected",
            candidates: atRisk,
            message: `${list(
              atRisk,
              candidates
            )} had the fewest votes but cannot be eliminated — their group needs every remaining candidate to meet its reserved minimum.`,
          });
        }
      }

      // If every remaining seat is committed to some floor, candidates outside
      // those groups can no longer win, so they are the ones to drop — even
      // when they are ahead on votes. This is the paper's rule that an unmarked
      // candidate goes first once the marked group's seats are all that remain.
      const unelectable = droppable.filter((j) => !canElect(j));
      const pool = unelectable.length > 0 ? unelectable : droppable;

      if (pool.length === 0) {
        throw new Error(
          `Count ${c}: no candidate can be elected or eliminated without breaking a reserved-seat minimum.`
        );
      }

      const low = Math.min(...pool.map((j) => votes[j]));
      const trailers = pool.filter((j) => votesEqual(votes[j], low));

      // Only report the restriction when it changed the outcome, i.e. someone
      // outside the pool was on fewer votes than whoever is now going out.
      if (unelectable.length > 0 && unelectable.length < droppable.length) {
        const lowestDroppable = Math.min(...droppable.map((j) => votes[j]));
        if (votesGreater(low, lowestDroppable)) {
          constraints.push({
            count: c,
            kind: "elimination-restricted-to-unelectable",
            candidates: unelectable,
            message: `Every remaining seat is reserved, so ${list(
              trailers,
              candidates
            )} is eliminated despite outpolling others still in the count — nobody outside the reserved groups can win a seat now.`,
          });
        }
      }

      chosen = pick(trailers, "elimination");
    }

    // Breaks a tie and records it, or returns the sole candidate unchanged.
    function pick(pool: number[], purpose: "election" | "elimination"): number {
      if (pool.length === 1) return pool[0];
      const provisional: CountRow = {
        count: c,
        quota,
        votes,
        transfers: [],
        elected: null,
        eliminated: null,
        totalLive,
      };
      const outcome = resolveTie(
        pool,
        purpose,
        [...counts, provisional],
        ordered,
        tieMethod
      );
      tieEvents.push({
        count: c,
        purpose,
        tied: pool,
        chosen: outcome.chosen,
        resolution: outcome.resolution,
      });
      return outcome.chosen;
    }

    // --- apply the outcome -------------------------------------------------
    let retained = 0;
    if (action === "elect") {
      // Surplus above the quota is transferred by scaling down the weight of
      // every ballot currently resting with this candidate.
      const v = votes[chosen];
      retained = Math.min(v, quota);
      const surplusFraction = v > 0 ? Math.max(0, (v - quota) / v) : 0;
      for (let i = 0; i < Y.length; i++) {
        if (Y[i][chosen] !== 1) continue;
        // The share of this ballot's weight that stays with the candidate is
        // what elected them; the rest travels on. Attributing it to the rank
        // the voter originally gave this candidate answers "which preference
        // did my vote actually get spent on".
        const spent = w[i] * (1 - surplusFraction);
        const r = castRank[i][chosen];
        if (spent > 0 && r > 0) usedAtRank[r - 1] += spent;
        w[i] *= surplusFraction;
      }
      seatsLeft--;
      elected.push(chosen);
      const g = groupOf[chosen];
      if (g !== -1) electedInGroup[g]++;
    } else {
      eliminated.push(chosen);
    }

    const g = groupOf[chosen];
    if (g !== -1) hopefulInGroup[g]--;
    hopeful.delete(chosen);
    removals.push({ candidate: chosen, retained });

    // --- shift preferences past the departing candidate (lines 31-33) ------
    for (let i = 0; i < Y.length; i++) {
      const rank = Y[i][chosen];
      if (rank > 0) {
        for (let j = 0; j < M; j++) {
          if (Y[i][j] > rank) Y[i][j]--;
        }
        Y[i][chosen] = 0;
      }
    }

    counts.push({
      count: c,
      quota,
      votes,
      transfers: new Array<number>(M).fill(0),
      elected: action === "elect" ? chosen : null,
      eliminated: action === "eliminate" ? chosen : null,
      totalLive,
    });
  }

  // --- transfers, computed once the whole history is known -----------------
  // `transfers` on row c is what moved when leaving count c for count c + 1:
  // the departing candidate shows their outflow, everyone else their inflow.
  for (let i = 0; i < counts.length - 1; i++) {
    const row = counts[i];
    const next = counts[i + 1];
    const { candidate, retained } = removals[i];
    for (let j = 0; j < M; j++) {
      row.transfers[j] =
        j === candidate ? retained - row.votes[j] : next.votes[j] - row.votes[j];
    }
  }

  // A count that stops short is a bug, not a result. Fail loudly rather than
  // returning an election with unfilled seats.
  if (elected.length !== nseats) {
    throw new Error(
      `Count ended with ${elected.length} of ${nseats} seats filled after ${c} counts. This is a bug in the count, not a property of the ballots.`
    );
  }
  for (const [gi, g] of groups.entries()) {
    if (electedInGroup[gi] < g.minSeats) {
      throw new Error(
        `Count ended with ${electedInGroup[gi]} seats for "${g.name}", below its reserved minimum of ${g.minSeats}.`
      );
    }
  }

  const seatsByGroup: Record<string, number> = {};
  groups.forEach((g, gi) => (seatsByGroup[g.id] = electedInGroup[gi]));

  return {
    candidates,
    elected,
    eliminated,
    withdrawn,
    emptiedByWithdrawal,
    counts,
    ties: tieEvents,
    constraints,
    orderedRanking: ordered,
    seatsByGroup,
    quotaAtStart,
    validBallots: ballots.length,
    invalidBallots: audit.invalid,
    correctedBallots: audit.corrected,
    rankEffect: {
      usedAtRank,
      neverUsed:
        ballots.length - usedAtRank.reduce((sum, x) => sum + x, 0),
      total: ballots.length,
    },
  };
}

function assertDisjoint(groups: Group[], M: number): void {
  const seen = new Map<number, string>();
  for (const g of groups) {
    for (const c of g.members) {
      if (c < 0 || c >= M) {
        throw new Error(`Group "${g.name}" references candidate index ${c}.`);
      }
      const other = seen.get(c);
      if (other !== undefined) {
        throw new Error(
          `Candidate ${c} is in both "${other}" and "${g.name}"; groups must be disjoint.`
        );
      }
      seen.set(c, g.name);
    }
  }
}

function list(indices: number[], names: string[]): string {
  return indices.map((i) => names[i]).join(", ");
}
