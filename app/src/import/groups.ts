import type { Group } from "../stv/types";

/**
 * Read a reserved-seat plan written as plain text, one group per line:
 *
 * ```
 * Women (10): A01, A02, A03
 * Minority bloc (2): B01, B02
 * ```
 *
 * The number in brackets is the group's seat floor; leave it out for a group
 * that is only being tracked, not guaranteed anything. Names must match the
 * candidate names in the ballot file exactly.
 */
export interface GroupPlan {
  groups: Group[];
  errors: string[];
  warnings: string[];
  /** Candidates named in no group at all. */
  unassigned: string[];
}

const LINE = /^(.*?)(?:\s*\((\d+)\))?\s*:\s*(.*)$/;

/** One group as written down, before its members are matched to the ballots. */
export interface GroupEntry {
  name: string;
  minSeats: number;
  /** Candidate names as written, to be matched against the ballot file. */
  members: string[];
}

export function parseGroupPlan(text: string, candidates: string[]): GroupPlan {
  const errors: string[] = [];
  const entries: GroupEntry[] = [];

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));

  lines.forEach((line, n) => {
    const m = LINE.exec(line);
    if (!m) {
      errors.push(
        `Line ${n + 1} is not "Group name (floor): candidate, candidate".`
      );
      return;
    }
    const [, rawName, rawFloor, rawMembers] = m;
    const name = rawName.trim();
    if (!name) {
      errors.push(`Line ${n + 1} has no group name.`);
      return;
    }
    entries.push({
      name,
      minSeats: rawFloor ? Number(rawFloor) : 0,
      members: rawMembers
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
    });
  });

  const plan = buildGroups(entries, candidates);
  plan.errors.unshift(...errors);
  return plan;
}

/**
 * Match written-down groups to the candidates on the ballots.
 *
 * Separate from the text reader because the same plan can arrive as a rules
 * file rather than as typing, and the rule that matters — that no candidate
 * holds two reserved categories — has to be enforced identically either way.
 */
export function buildGroups(
  entries: GroupEntry[],
  candidates: string[]
): GroupPlan {
  const errors: string[] = [];
  const warnings: string[] = [];
  const groups: Group[] = [];

  const index = new Map<string, number>();
  candidates.forEach((name, i) => index.set(name.trim().toLowerCase(), i));

  // Which group claimed each candidate, so an overlap can name both groups.
  const claimedBy = new Map<number, string>();

  entries.forEach((entry) => {
    const { name } = entry;
    const members: number[] = [];
    for (const wanted of entry.members) {
      const j = index.get(wanted.toLowerCase());
      if (j === undefined) {
        errors.push(`"${wanted}" (${name}) is not a candidate in the ballots.`);
        continue;
      }
      // Disjoint groups are a hard requirement of the count, so an overlap is
      // named rather than resolved: only the group's own members can fill its
      // floor, and a candidate counted twice would fill two floors at once.
      const already = claimedBy.get(j);
      if (already !== undefined) {
        errors.push(
          `${candidates[j]} is in both ${already} and ${name}. Each candidate can hold only one reserved category.`
        );
        continue;
      }
      claimedBy.set(j, name);
      members.push(j);
    }

    const minSeats = entry.minSeats;
    if (!Number.isInteger(minSeats) || minSeats < 0) {
      errors.push(`${name} has a floor of "${minSeats}", which is not a whole number of seats.`);
    } else if (minSeats > members.length) {
      errors.push(
        `${name} reserves ${minSeats} seats but only ${members.length} of its candidates are standing.`
      );
    }
    if (members.length === 0) warnings.push(`${name} has no candidates.`);

    groups.push({
      id: `g${groups.length + 1}`,
      name,
      members,
      minSeats: Number.isInteger(minSeats) && minSeats > 0 ? minSeats : 0,
    });
  });

  const unassigned = candidates.filter((_, i) => !claimedBy.has(i));

  return { groups, errors, warnings, unassigned };
}
