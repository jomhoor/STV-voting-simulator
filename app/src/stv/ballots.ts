import type { Ballots, CorrectedBallot, InvalidBallot } from "./types";

export interface BallotAudit {
  /** Ballots that will be counted, in input order. */
  valid: Ballots;
  /** Their row indices in the original input. */
  validIndices: number[];
  invalid: InvalidBallot[];
  /** Ballots truncated to their valid prefix under `invalidPartial`. */
  corrected: CorrectedBallot[];
}

/**
 * Check and prepare ballots before counting.
 *
 * Following the reference package with `equal.ranking = FALSE`, a ballot is
 * valid when its non-zero entries are exactly the consecutive integers
 * 1, 2, ..., r in some order — no duplicates, no gaps, nothing out of range.
 * A zero means no preference was expressed.
 *
 * Without this, a malformed ballot is not rejected but silently miscounted:
 * a row with two first preferences would award its whole vote to whichever
 * candidate happens to sit earlier in the column order.
 *
 * With `invalidPartial`, a ballot is instead accepted up to its last good
 * preference and the remainder discarded, so 1,2,3,4,4,6 counts as 1,2,3.
 */
export function prepareBallots(
  ballots: Ballots,
  ncandidates: number,
  options: { invalidPartial?: boolean } = {}
): BallotAudit {
  const audit: BallotAudit = {
    valid: [],
    validIndices: [],
    invalid: [],
    corrected: [],
  };

  ballots.forEach((row, index) => {
    if (row.length !== ncandidates) {
      audit.invalid.push({
        index,
        reason: `has ${row.length} entries, expected ${ncandidates}`,
      });
      return;
    }

    // Entries must be whole numbers in 0..ncandidates.
    const malformed = row.findIndex(
      (v) => !Number.isFinite(v) || !Number.isInteger(v) || v < 0 || v > ncandidates
    );
    if (malformed !== -1) {
      audit.invalid.push({
        index,
        reason: `preference ${row[malformed]} is not a whole number in 0..${ncandidates}`,
      });
      return;
    }

    // How many candidates hold each rank.
    const atRank = new Array<number>(ncandidates + 1).fill(0);
    for (const v of row) if (v > 0) atRank[v]++;

    // The longest prefix 1..k where every rank is used exactly once.
    let k = 0;
    while (k + 1 <= ncandidates && atRank[k + 1] === 1) k++;

    const expressed = row.reduce((n, v) => n + (v > 0 ? 1 : 0), 0);

    if (expressed === 0) {
      audit.invalid.push({ index, reason: "no preferences expressed" });
      return;
    }

    if (k === expressed) {
      // Already a clean 1..r with no duplicates or gaps.
      audit.valid.push(row.slice());
      audit.validIndices.push(index);
      return;
    }

    const firstBad = describeFault(atRank, k, ncandidates);

    if (!options.invalidPartial) {
      audit.invalid.push({ index, reason: firstBad });
      return;
    }

    if (k === 0) {
      audit.invalid.push({ index, reason: `${firstBad}; no valid preferences` });
      return;
    }

    const truncated = row.map((v) => (v >= 1 && v <= k ? v : 0));
    audit.corrected.push({ index, from: row.slice(), to: truncated.slice() });
    audit.valid.push(truncated);
    audit.validIndices.push(index);
  });

  return audit;
}

function describeFault(
  atRank: number[],
  k: number,
  ncandidates: number
): string {
  const next = k + 1;
  if (next <= ncandidates && atRank[next] > 1) {
    return `preference ${next} given to ${atRank[next]} candidates`;
  }
  // A rank beyond the break is in use, so `next` was skipped.
  for (let r = next + 1; r <= ncandidates; r++) {
    if (atRank[r] > 0) return `preference ${next} skipped`;
  }
  return `preferences are not consecutive from 1`;
}
