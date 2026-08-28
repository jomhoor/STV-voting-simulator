/**
 * Can a set of reserved-seat floors actually be met by the people standing?
 *
 * Two questions hide inside that one, and only the first is arithmetic.
 *
 * **Does it fit.** The floors added together cannot exceed the seats. If they
 * equal the seats there is nothing left to contest, which is legal and worth
 * saying out loud.
 *
 * **Can it be assigned.** The count requires disjoint groups, so each candidate
 * fills at most one reserved seat. That makes feasibility a matching question,
 * and matching fails in ways addition does not catch: two categories can each
 * look satisfiable on its own and be jointly impossible because they draw on
 * the same few people. Hall's condition is the exact statement — for *every*
 * combination of categories, the number of people eligible for at least one of
 * them must be at least the sum of their floors.
 *
 * When it fails, naming the offending combination is the whole value: "reduce a
 * floor" is not advice until you know which one.
 */

export interface Candidate {
  id: string;
  /** Every category this person belongs to, whether or not it has a floor. */
  categories: string[];
}

export interface FeasibilityInput {
  candidates: Candidate[];
  seats: number;
  /** Category name to reserved-seat floor. Categories absent here are tracked, not reserved. */
  floors: Record<string, number>;
  /** Candidate ids withdrawn after nomination; they can fill nothing. */
  withdrawn?: string[];
}

export interface CategoryReport {
  name: string;
  floor: number;
  /** Candidates in this category who are still standing. */
  standing: number;
  /**
   * The largest floor this category could carry before the whole plan became
   * infeasible, holding the others fixed. Equal to `floor` means no slack: this
   * is a constraint that binds.
   */
  headroom: number;
}

export interface Violation {
  /** The categories that cannot be satisfied together. */
  categories: string[];
  /** Seats their floors demand between them. */
  need: number;
  /** People eligible for at least one of them. */
  available: number;
  /** Candidates who qualify for more than one of the offending categories. */
  shared: string[];
}

export interface FeasibilityReport {
  seats: number;
  standing: number;
  totalFloors: number;
  /** Seats not claimed by any floor. Negative when the floors overcommit. */
  freeSeats: number;
  feasible: boolean;
  errors: string[];
  warnings: string[];
  categories: CategoryReport[];
  /** When feasible: the category each candidate should declare. */
  assignment: Record<string, string>;
  /** When infeasible for a reason addition cannot see. */
  violation?: Violation;
}

/* ------------------------------------------------------------- the matching */

/**
 * Maximum bipartite matching by augmenting paths (Kuhn's algorithm).
 *
 * Each reserved seat is one slot, so a category with a floor of three becomes
 * three slots sharing a candidate list. The plan is assignable exactly when
 * every slot can be matched to a distinct candidate.
 */
function match(
  slotCandidates: number[][],
  nCandidates: number
): { slotOf: number[]; matched: number } {
  const slotOf = new Array<number>(nCandidates).fill(-1);
  let matched = 0;

  const augment = (slot: number, seen: boolean[]): boolean => {
    for (const c of slotCandidates[slot]) {
      if (seen[c]) continue;
      seen[c] = true;
      if (slotOf[c] === -1 || augment(slotOf[c], seen)) {
        slotOf[c] = slot;
        return true;
      }
    }
    return false;
  };

  for (let s = 0; s < slotCandidates.length; s++) {
    if (augment(s, new Array<boolean>(nCandidates).fill(false))) matched++;
  }
  return { slotOf, matched };
}

/** Whether every floor can be filled by distinct standing candidates. */
function assignable(
  categories: string[],
  floors: Record<string, number>,
  eligible: Map<string, number[]>,
  nCandidates: number
): boolean {
  const slots: number[][] = [];
  for (const name of categories) {
    const list = eligible.get(name) ?? [];
    for (let k = 0; k < (floors[name] ?? 0); k++) slots.push(list);
  }
  return match(slots, nCandidates).matched === slots.length;
}

/**
 * Find a set of categories that cannot be satisfied together.
 *
 * With few categories the exhaustive search is both cheap and exact, and it
 * finds the *smallest* offending set, which is the one worth reporting: naming
 * two categories is actionable where naming nine is not.
 */
function findViolation(
  categories: string[],
  floors: Record<string, number>,
  eligible: Map<string, number[]>
): string[] | undefined {
  const reserved = categories.filter((c) => (floors[c] ?? 0) > 0);
  if (reserved.length > 20) return undefined;

  const subsets: string[][] = [];
  for (let mask = 1; mask < 1 << reserved.length; mask++) {
    subsets.push(reserved.filter((_, i) => mask & (1 << i)));
  }
  subsets.sort((a, b) => a.length - b.length);

  for (const subset of subsets) {
    const need = subset.reduce((s, c) => s + (floors[c] ?? 0), 0);
    const pool = new Set<number>();
    for (const c of subset) for (const i of eligible.get(c) ?? []) pool.add(i);
    if (pool.size < need) return subset;
  }
  return undefined;
}

/* --------------------------------------------------------------- the report */

export function feasibility(input: FeasibilityInput): FeasibilityReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const withdrawn = new Set(input.withdrawn ?? []);

  const standingList = input.candidates.filter((c) => !withdrawn.has(c.id));
  const nStanding = standingList.length;

  // Every category anyone belongs to, plus any named only by a floor.
  const names = new Set<string>();
  for (const c of standingList) for (const cat of c.categories) names.add(cat);
  for (const name of Object.keys(input.floors)) names.add(name);
  const categories = [...names].sort();

  const eligible = new Map<string, number[]>();
  for (const name of categories) {
    eligible.set(
      name,
      standingList.flatMap((c, i) => (c.categories.includes(name) ? [i] : []))
    );
  }

  const floors = input.floors;
  const totalFloors = categories.reduce((s, c) => s + (floors[c] ?? 0), 0);
  const freeSeats = input.seats - totalFloors;

  // --- the arithmetic -----------------------------------------------------
  if (input.seats < 1) errors.push("Set the number of seats.");
  if (nStanding < input.seats) {
    errors.push(
      `${input.seats} seats but only ${nStanding} candidates standing.`
    );
  }
  if (totalFloors > input.seats) {
    errors.push(
      `The floors add up to ${totalFloors} seats but there are only ${input.seats} to fill. Nothing can satisfy them.`
    );
  } else if (totalFloors === input.seats && totalFloors > 0) {
    warnings.push(
      `Every one of the ${input.seats} seats is reserved, so no seat is open to the field as a whole. The count would decide who fills each category, not who sits.`
    );
  }
  for (const name of categories) {
    const floor = floors[name] ?? 0;
    const have = (eligible.get(name) ?? []).length;
    if (floor > have) {
      errors.push(
        `${name} reserves ${floor} seats but only ${have} of its candidates are standing.`
      );
    }
  }

  // --- the assignment -----------------------------------------------------
  const canAssign =
    totalFloors <= input.seats &&
    assignable(categories, floors, eligible, nStanding);

  let violation: Violation | undefined;
  if (!canAssign && totalFloors <= input.seats) {
    const offenders = findViolation(categories, floors, eligible);
    if (offenders) {
      const pool = new Set<number>();
      for (const c of offenders) for (const i of eligible.get(c) ?? []) pool.add(i);
      const need = offenders.reduce((s, c) => s + (floors[c] ?? 0), 0);
      const shared = standingList
        .filter((c) => c.categories.filter((x) => offenders.includes(x)).length > 1)
        .map((c) => c.id);
      violation = { categories: offenders, need, available: pool.size, shared };
      errors.push(
        `${offenders.join(" and ")} need ${need} seats between them, but only ${
          pool.size
        } candidates qualify for any of them. One person can fill only one reserved seat.`
      );
    } else {
      errors.push(
        "The floors cannot all be filled by distinct candidates, and no small combination explains it."
      );
    }
  }

  // --- how much slack each floor has --------------------------------------
  const report: CategoryReport[] = categories.map((name) => {
    const floor = floors[name] ?? 0;
    const have = (eligible.get(name) ?? []).length;

    // Raise this floor until either the seats or the assignment gives out.
    let headroom = floor;
    if (canAssign) {
      for (let f = floor; f <= have; f++) {
        const trial = { ...floors, [name]: f };
        const total = categories.reduce((s, c) => s + (trial[c] ?? 0), 0);
        if (total > input.seats) break;
        if (!assignable(categories, trial, eligible, nStanding)) break;
        headroom = f;
      }
    }
    return { name, floor, standing: have, headroom };
  });

  // --- who declares what --------------------------------------------------
  const assignment: Record<string, string> = {};
  if (canAssign) {
    const slots: { name: string; list: number[] }[] = [];
    for (const name of categories) {
      const list = eligible.get(name) ?? [];
      for (let k = 0; k < (floors[name] ?? 0); k++) slots.push({ name, list });
    }
    const { slotOf } = match(
      slots.map((s) => s.list),
      nStanding
    );
    slotOf.forEach((slot, candidate) => {
      if (slot !== -1) assignment[standingList[candidate].id] = slots[slot].name;
    });
  }

  return {
    seats: input.seats,
    standing: nStanding,
    totalFloors,
    freeSeats,
    feasible: errors.length === 0,
    errors,
    warnings,
    categories: report,
    assignment,
    violation,
  };
}
