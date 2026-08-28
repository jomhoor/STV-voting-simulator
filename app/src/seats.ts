/**
 * Turning a percentage in the rules into a whole number of seats.
 *
 * The obvious expression is wrong. `Math.ceil((7 / 100) * 100)` is 8, not 7,
 * because 7/100 is not representable in binary and the product lands a hair
 * above the integer. Across percentages 1–99 and chambers up to 300 seats there
 * are forty such cases, and each one silently reserves an extra seat.
 *
 * Multiplying before dividing removes most of it, since `7 * 100` is exact; the
 * rounding step removes the rest. A rule that says "at least 30%" has to produce
 * the same integer for everyone who works it out, or the disagreement surfaces
 * on count night.
 */
export interface SeatsFromPercent {
  /** The whole number of seats the rule reserves. */
  seats: number;
  /** The unrounded figure, tidied of floating-point noise, for display. */
  exact: number;
  /** True when the percentage did not land on a whole seat. */
  rounded: boolean;
}

export function seatsFromPercent(
  percent: number,
  totalSeats: number
): SeatsFromPercent {
  if (!Number.isFinite(percent) || !Number.isFinite(totalSeats)) {
    return { seats: 0, exact: 0, rounded: false };
  }
  const pct = Math.min(100, Math.max(0, percent));
  // Multiply first: `pct * totalSeats` is exact for whole percentages, so only
  // the division introduces error, and that is what the rounding absorbs.
  const exact = Math.round(((pct * totalSeats) / 100) * 1e9) / 1e9;
  const seats = Math.ceil(exact);
  return { seats, exact, rounded: seats !== exact };
}
