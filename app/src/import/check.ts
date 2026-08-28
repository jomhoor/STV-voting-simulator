import type { GroupPlan } from "./groups";
import type { ParsedBallots } from "./parse";

/**
 * Whether an imported election can be counted, and what the reader should be
 * told about it either way.
 *
 * This is the whole of the panel's judgement, kept out of the panel so it can
 * be checked directly. Errors block the count; warnings describe something the
 * reader needs to know before trusting the result — including every assumption
 * the ballot reader had to make.
 */
export interface ImportIssues {
  errors: string[];
  warnings: string[];
}

export interface ImportCheck {
  parsed?: ParsedBallots;
  parseError?: string;
  seats: number;
  plan?: GroupPlan;
  /** Candidate indices withdrawn, as resolved from the typed names. */
  withdrawn: number[];
  /** Names typed into the withdrawal field that matched no candidate. */
  withdrawnErrors: string[];
}

export function checkImport(input: ImportCheck): ImportIssues {
  const errors: string[] = [];
  const warnings: string[] = [];
  const { parsed, plan, seats, withdrawn } = input;

  if (input.parseError) errors.push(input.parseError);
  if (!parsed) return { errors, warnings };

  warnings.push(...parsed.notes);
  if (parsed.ballots.length === 0) errors.push("No ballots were read.");
  if (seats < 1) errors.push("Set the number of seats.");
  errors.push(...input.withdrawnErrors);

  const standing = parsed.candidates.length - withdrawn.length;
  if (seats > standing) {
    errors.push(
      withdrawn.length
        ? `${seats} seats but only ${standing} candidates still standing after ${withdrawn.length} withdrew.`
        : `${seats} seats but only ${parsed.candidates.length} candidates.`
    );
  }
  if (withdrawn.length) {
    warnings.push(
      `${withdrawn.length} candidates are withdrawn. They are struck from every ballot before the count and the preferences behind them close up.`
    );
  }

  if (plan) {
    errors.push(...plan.errors);
    warnings.push(...plan.warnings);

    // A floor can only be filled by candidates who are still standing, so a
    // withdrawal can make a previously satisfiable plan impossible. Only that
    // case is reported here: a floor larger than the group has ever been was
    // already caught when the plan was read, and saying it twice in slightly
    // different words reads like two separate problems.
    for (const g of plan.groups) {
      const left = g.members.filter((c) => !withdrawn.includes(c)).length;
      if (g.minSeats > left && g.minSeats <= g.members.length) {
        errors.push(
          `${g.name} reserves ${g.minSeats} seats but only ${left} of its candidates are still standing.`
        );
      }
    }

    const reserved = plan.groups.reduce((s, g) => s + g.minSeats, 0);
    if (reserved > seats) {
      errors.push(`${reserved} seats reserved but only ${seats} to fill.`);
    } else if (reserved === seats && reserved > 0) {
      warnings.push(
        `All ${seats} seats are reserved, so no seat is open to the field as a whole.`
      );
    }
  }

  return { errors, warnings };
}

/**
 * Resolve typed candidate names to indices, naming anything that matched
 * nothing rather than quietly ignoring it — a withdrawal that failed to apply
 * because of a typo would change the result without telling anyone.
 */
export function resolveWithdrawn(
  text: string,
  candidates: string[]
): { withdrawn: number[]; errors: string[] } {
  const index = new Map(candidates.map((n, i) => [n.trim().toLowerCase(), i]));
  const withdrawn: number[] = [];
  const errors: string[] = [];

  for (const token of text.split(",")) {
    const wanted = token.trim();
    if (!wanted) continue;
    const j = index.get(wanted.toLowerCase());
    if (j === undefined) {
      errors.push(`"${wanted}" is not a candidate, so it cannot be withdrawn.`);
    } else if (!withdrawn.includes(j)) {
      withdrawn.push(j);
    }
  }

  return { withdrawn: withdrawn.sort((a, b) => a - b), errors };
}
