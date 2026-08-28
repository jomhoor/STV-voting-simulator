import { buildGroups } from "../import/groups";
import type { GroupEntry, GroupPlan } from "../import/groups";
import { resolveWithdrawn } from "../import/check";
import type { StvOptions, TieMethod } from "../stv/types";

/**
 * The rules of a count, written down before it is run.
 *
 * The point of a separate file is that "which quota, which tie-break, which
 * floors, which seed" stops being something the operator remembers setting and
 * becomes an artifact that can be committed, published alongside the ballots,
 * and handed to someone who wants to reproduce the result. A count is only
 * reproducible if its rules are as public as its ballots.
 *
 * Reading is deliberately strict. Every default in this file is a decision
 * someone might contest, so a misspelt key is reported rather than ignored: a
 * rules file that silently counts under different rules than it appears to is
 * worse than one that refuses to load.
 */
export interface Rules {
  title?: string;
  seats?: number;
  quota?: "droop" | "hare";
  /** Whether the quota falls as ballots exhaust. Default true. */
  quotaDeclines?: boolean;
  tieBreak?: "forwards" | "backwards" | "ordered";
  /** Fixed before voting, so the random fallback is a draw and not a choice. */
  seed?: number;
  eps?: number;
  /** Count a malformed ballot up to its last good preference. Default true. */
  countPartialBallots?: boolean;
  withdrawn?: string[];
  reserved?: { name: string; seats?: number; candidates: string[] }[];
}

export interface ReadRules {
  options: StvOptions;
  plan: GroupPlan;
  title?: string;
  errors: string[];
  warnings: string[];
}

const TIES: Record<string, TieMethod> = {
  forwards: "f",
  backwards: "b",
  ordered: "o",
};

const KNOWN = new Set([
  "title",
  "seats",
  "quota",
  "quotaDeclines",
  "tieBreak",
  "seed",
  "eps",
  "countPartialBallots",
  "withdrawn",
  "reserved",
]);

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Turn a parsed rules document into engine options, resolving every candidate
 * name against the ballot file so a name that matches nothing is an error
 * rather than a floor that quietly stops applying.
 *
 * `seatsFromFile` is the seat count the ballot file declares; the rules file
 * may confirm it but a disagreement is refused, because one of the two
 * documents is then wrong and guessing which would decide the election.
 */
export function readRules(
  doc: unknown,
  candidates: string[],
  seatsFromFile?: number
): ReadRules {
  const errors: string[] = [];
  const warnings: string[] = [];
  const empty: GroupPlan = {
    groups: [],
    errors: [],
    warnings: [],
    unassigned: candidates.slice(),
  };

  if (!isObject(doc)) {
    return {
      options: { nseats: 0 },
      plan: empty,
      errors: ["The rules file is not a JSON object."],
      warnings,
    };
  }

  for (const key of Object.keys(doc)) {
    if (!KNOWN.has(key)) {
      errors.push(
        `"${key}" is not a rule this counter knows. Check the spelling; nothing is applied by guessing.`
      );
    }
  }

  /* ----------------------------------------------------------------- seats */

  let nseats = 0;
  if (doc.seats !== undefined) {
    if (typeof doc.seats !== "number" || !Number.isInteger(doc.seats) || doc.seats < 1) {
      errors.push(`"seats" must be a whole number of seats, at least 1.`);
    } else {
      nseats = doc.seats;
    }
  }
  if (nseats && seatsFromFile && nseats !== seatsFromFile) {
    errors.push(
      `The rules say ${nseats} seats and the ballot file says ${seatsFromFile}. One of them is wrong, and it is not for the counter to decide which.`
    );
  }
  if (!nseats && seatsFromFile) nseats = seatsFromFile;
  if (!nseats) errors.push(`No seat count: set "seats" in the rules.`);

  /* ------------------------------------------------------------ the method */

  const options: StvOptions = { nseats };

  if (doc.quota !== undefined) {
    if (doc.quota === "hare") options.quotaHare = true;
    else if (doc.quota !== "droop") {
      errors.push(`"quota" must be "droop" or "hare".`);
    }
  }

  if (doc.quotaDeclines !== undefined) {
    if (typeof doc.quotaDeclines !== "boolean") {
      errors.push(`"quotaDeclines" must be true or false.`);
    } else {
      options.constantQuota = !doc.quotaDeclines;
    }
  }

  if (doc.tieBreak !== undefined) {
    const t = TIES[String(doc.tieBreak)];
    if (!t) {
      errors.push(`"tieBreak" must be "forwards", "backwards" or "ordered".`);
    } else {
      options.ties = t;
    }
  }

  if (doc.seed !== undefined) {
    if (typeof doc.seed !== "number" || !Number.isInteger(doc.seed)) {
      errors.push(`"seed" must be a whole number.`);
    } else {
      options.seed = doc.seed;
    }
  } else {
    warnings.push(
      "No seed is declared. If a tie reaches the random draw the result will not be reproducible; fix a seed before voting opens, not after."
    );
  }

  if (doc.eps !== undefined) {
    if (typeof doc.eps !== "number" || !(doc.eps >= 0)) {
      errors.push(`"eps" must be a number, zero or above.`);
    } else {
      options.eps = doc.eps;
    }
  }

  if (doc.countPartialBallots !== undefined) {
    if (typeof doc.countPartialBallots !== "boolean") {
      errors.push(`"countPartialBallots" must be true or false.`);
    } else {
      options.invalidPartial = doc.countPartialBallots;
    }
  } else {
    options.invalidPartial = true;
  }

  /* ------------------------------------------------------------ withdrawal */

  if (doc.withdrawn !== undefined) {
    if (!Array.isArray(doc.withdrawn) || doc.withdrawn.some((x) => typeof x !== "string")) {
      errors.push(`"withdrawn" must be a list of candidate names.`);
    } else {
      const w = resolveWithdrawn(doc.withdrawn.join(","), candidates);
      errors.push(...w.errors);
      if (w.withdrawn.length) options.withdrawn = w.withdrawn;
    }
  }

  /* -------------------------------------------------------------- reserved */

  let plan = empty;
  if (doc.reserved !== undefined) {
    if (!Array.isArray(doc.reserved)) {
      errors.push(`"reserved" must be a list of categories.`);
    } else {
      const entries: GroupEntry[] = [];
      doc.reserved.forEach((raw, i) => {
        if (!isObject(raw)) {
          errors.push(`Reserved category ${i + 1} is not an object.`);
          return;
        }
        const name = typeof raw.name === "string" ? raw.name.trim() : "";
        if (!name) {
          errors.push(`Reserved category ${i + 1} has no "name".`);
          return;
        }
        if (!Array.isArray(raw.candidates) || raw.candidates.some((c) => typeof c !== "string")) {
          errors.push(`${name} needs "candidates" as a list of names.`);
          return;
        }
        entries.push({
          name,
          minSeats: raw.seats === undefined ? 0 : Number(raw.seats),
          members: (raw.candidates as string[]).map((c) => c.trim()).filter(Boolean),
        });
      });
      plan = buildGroups(entries, candidates);
      errors.push(...plan.errors);
      warnings.push(...plan.warnings);
    }
  }

  if (plan.groups.length) options.groups = plan.groups;

  const reserved = plan.groups.reduce((s, g) => s + g.minSeats, 0);
  if (nseats && reserved > nseats) {
    errors.push(`${reserved} seats are reserved but only ${nseats} are being filled.`);
  }

  return {
    options,
    plan,
    title: typeof doc.title === "string" ? doc.title : undefined,
    errors,
    warnings,
  };
}
