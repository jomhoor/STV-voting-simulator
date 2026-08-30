import type { Ballots } from "../stv/types";

/**
 * The commission's "درصد رای" measure, reconstructed from ranked ballots, and
 * the divergence between it and the transferable count.
 *
 * The rule is theirs: on each ballot, every candidate named within the first
 * `seats` positions receives one vote, and the total is divided by the number
 * of ballots. It is a reconstruction rather than a result — the commission said
 * so plainly, since summing preferences adds quantities with different units —
 * but it is the only measure of breadth the published data supports, and
 * applying the identical rule to simulated ballots is what makes a simulation
 * comparable to the election it is modelling.
 *
 * Two properties are worth stating because they are easy to mistake for
 * findings. The measure depends on how deep voters rank, so it partly measures
 * the voter rather than the candidate. And plurality elects the top `seats` by
 * this very score, so anyone it elects necessarily outranks anyone it does
 * not — the two sets cannot interleave, and their separation is a definition
 * rather than evidence.
 */
export interface BreadthReport {
  /** Share of ballots naming each candidate within the first `seats` places. */
  percent: number[];
  /** Candidate indices plurality-at-large would elect, strongest first. */
  pluralityWinners: number[];
}

export function breadth(ballots: Ballots, seats: number): BreadthReport {
  const M = ballots[0]?.length ?? 0;
  const named = new Array<number>(M).fill(0);
  for (const row of ballots) {
    for (let j = 0; j < M; j++) {
      if (row[j] > 0 && row[j] <= seats) named[j]++;
    }
  }
  const n = ballots.length;
  const percent = named.map((c) => (n > 0 ? (c / n) * 100 : 0));

  const pluralityWinners = named
    .map((_, j) => j)
    .sort((a, b) => named[b] - named[a] || a - b)
    .slice(0, seats);

  return { percent, pluralityWinners };
}

export interface Divergence {
  /** Elected by both methods. */
  both: number[];
  /** Elected by the transferable count only. */
  transferableOnly: number[];
  /** Elected by plurality-at-large only. */
  pluralityOnly: number[];
  /** Seats on which the two methods disagree. */
  differing: number;
  /** Breadth range of those the transferable count elected alone. */
  transferableOnlyRange: [number, number] | null;
  /** Breadth range of those plurality elected alone. */
  pluralityOnlyRange: [number, number] | null;
}

export function divergence(
  transferableWinners: number[],
  report: BreadthReport
): Divergence {
  const stv = new Set(transferableWinners);
  const plu = new Set(report.pluralityWinners);
  const both: number[] = [];
  const transferableOnly: number[] = [];
  const pluralityOnly: number[] = [];

  for (const c of transferableWinners) {
    (plu.has(c) ? both : transferableOnly).push(c);
  }
  for (const c of report.pluralityWinners) {
    if (!stv.has(c)) pluralityOnly.push(c);
  }

  const range = (xs: number[]): [number, number] | null =>
    xs.length
      ? [
          Math.min(...xs.map((c) => report.percent[c])),
          Math.max(...xs.map((c) => report.percent[c])),
        ]
      : null;

  return {
    both,
    transferableOnly,
    pluralityOnly,
    differing: transferableOnly.length,
    transferableOnlyRange: range(transferableOnly),
    pluralityOnlyRange: range(pluralityOnly),
  };
}
