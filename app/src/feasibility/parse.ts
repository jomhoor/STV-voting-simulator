import { seatsFromPercent } from "../seats";
import type { Candidate } from "./check";

/**
 * Readers for the two things a feasibility check needs: who is standing and
 * what they are, and what the rules propose to reserve.
 *
 * Both are plain text, because the list has to be written and checked by the
 * people arguing about the rules, not exported from a system that does not
 * exist yet.
 */

export interface CandidateList {
  candidates: Candidate[];
  /** Every category anyone declared, in the order first seen. */
  categories: string[];
  errors: string[];
  warnings: string[];
}

/**
 * One candidate per line, `id: category, category`:
 *
 * ```
 * C01: woman, ethnicity-A
 * C02: man
 * ```
 *
 * Categories are free text; whatever the organisation calls them is what the
 * report calls them. A line with no categories is a candidate who declares
 * nothing and can only take an unreserved seat.
 */
export function parseCandidateList(text: string): CandidateList {
  const errors: string[] = [];
  const warnings: string[] = [];
  const candidates: Candidate[] = [];
  const categories: string[] = [];
  const seen = new Set<string>();

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));

  lines.forEach((line, n) => {
    const colon = line.indexOf(":");
    if (colon === -1) {
      errors.push(`Line ${n + 1} is not "candidate: category, category".`);
      return;
    }
    const id = line.slice(0, colon).trim();
    if (!id) {
      errors.push(`Line ${n + 1} has no candidate name.`);
      return;
    }
    if (seen.has(id.toLowerCase())) {
      errors.push(`${id} appears more than once.`);
      return;
    }
    seen.add(id.toLowerCase());

    const own: string[] = [];
    for (const token of line.slice(colon + 1).split(",")) {
      const cat = token.trim();
      if (!cat) continue;
      if (own.includes(cat)) continue;
      own.push(cat);
      if (!categories.includes(cat)) categories.push(cat);
    }
    if (own.length === 0) {
      warnings.push(`${id} declares no category and can only take a free seat.`);
    }
    candidates.push({ id, categories: own });
  });

  if (candidates.length === 0) errors.push("No candidates were listed.");
  return { candidates, categories, errors, warnings };
}

export interface FloorSpec {
  seats: number;
  floors: Record<string, number>;
  errors: string[];
  warnings: string[];
}

/**
 * The proposed rules, one per line:
 *
 * ```
 * seats: 36
 * woman: 11
 * ethnicity-A: 2
 * ```
 *
 * A category not listed here is tracked but reserves nothing, which is a
 * meaningful thing to say: it appears in the report with a floor of zero and
 * its own headroom, so the effect of adding a floor can be read off before it
 * is proposed.
 */
export function parseFloors(text: string, known: string[]): FloorSpec {
  const errors: string[] = [];
  const warnings: string[] = [];
  const floors: Record<string, number> = {};
  let seats = 0;

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));

  lines.forEach((line, n) => {
    const colon = line.lastIndexOf(":");
    if (colon === -1) {
      errors.push(`Line ${n + 1} is not "name: number".`);
      return;
    }
    const name = line.slice(0, colon).trim();
    const raw = line.slice(colon + 1).trim();

    // A floor may be given as a percentage of the seats, which is how rules are
    // usually written — and rounding it is exactly where two readings diverge,
    // so the report says which integer was used.
    const asPercent = /^(\d+(?:\.\d+)?)\s*%$/.exec(raw);
    let value: number;
    if (asPercent) {
      if (seats < 1) {
        errors.push(
          `${name} is given as a percentage, but the seats have not been set yet. Put "seats:" first.`
        );
        return;
      }
      const got = seatsFromPercent(Number(asPercent[1]), seats);
      value = got.seats;
      if (got.rounded) {
        warnings.push(
          `${name} at ${asPercent[1]}% of ${seats} seats is ${got.exact}, rounded up to ${value}. Write the whole number into the rules so it cannot be read two ways.`
        );
      }
    } else {
      value = Number(raw);
      if (!Number.isFinite(value) || !Number.isInteger(value) || value < 0) {
        errors.push(`"${raw}" (${name}) is not a whole number of seats.`);
        return;
      }
    }

    if (name.toLowerCase() === "seats") {
      seats = value;
      return;
    }
    if (!known.includes(name)) {
      errors.push(
        `"${name}" is not a category any candidate declared. Check the spelling against the list.`
      );
      return;
    }
    if (name in floors) warnings.push(`${name} is given a floor twice.`);
    floors[name] = value;
  });

  if (seats < 1) errors.push('Set the seats, e.g. "seats: 36".');
  return { seats, floors, errors, warnings };
}
