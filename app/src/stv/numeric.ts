/**
 * Tolerant comparison of vote totals.
 *
 * Vote totals are sums of floating-point ballot weights produced by successive
 * surplus transfers, so two candidates who are mathematically tied routinely
 * differ in the last bits. Comparing them with `===` lets that rounding noise
 * decide who is elected or eliminated, silently bypassing the tie-breaking rule
 * that was declared before the count. Every comparison of vote totals must go
 * through these helpers.
 */

/**
 * Relative tolerance. Vote totals scale with the size of the electorate, so the
 * tolerance is scaled by magnitude rather than fixed — with an absolute floor
 * so that totals near zero still compare sensibly.
 */
export const VOTE_TOLERANCE = 1e-9;

function scale(a: number, b: number): number {
  return VOTE_TOLERANCE * Math.max(1, Math.abs(a), Math.abs(b));
}

/** True when `a` and `b` are equal to within rounding. */
export function votesEqual(a: number, b: number): boolean {
  return Math.abs(a - b) <= scale(a, b);
}

/** True when `a` is greater than or equal to `b`, to within rounding. */
export function votesAtLeast(a: number, b: number): boolean {
  return a > b || votesEqual(a, b);
}

/** True when `a` is strictly greater than `b` by more than rounding. */
export function votesGreater(a: number, b: number): boolean {
  return a - b > scale(a, b);
}
