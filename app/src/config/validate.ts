import type { AppState } from "./model";
import {
  allocatedCandidates,
  effectiveVoters,
  totalReserved,
} from "./model";

export interface Issue {
  level: "error" | "warning";
  /** Where to show it inline: "seats", "total", or "group:<index>:<field>". */
  field?: string;
  message: string;
}

/**
 * Check the configuration before a count is attempted.
 *
 * Errors describe elections that cannot be counted at all and block the run;
 * warnings describe elections that will count but probably won't mean what the
 * user intends.
 */
export function validate(state: AppState): Issue[] {
  const issues: Issue[] = [];
  const total = allocatedCandidates(state);
  const reserved = totalReserved(state);
  const voters = effectiveVoters(state);

  // --- errors -------------------------------------------------------------
  if (state.groups.length === 0) {
    issues.push({ level: "error", message: "Add at least one group." });
  }

  if (total < 1) {
    issues.push({
      level: "error",
      field: "total",
      message: "No candidates are standing.",
    });
  }

  if (state.seats > total) {
    issues.push({
      level: "error",
      field: "seats",
      message: `${state.seats} seats but only ${total} candidates standing. Reduce the seats or add candidates.`,
    });
  }

  if (reserved > state.seats) {
    issues.push({
      level: "error",
      field: "seats",
      message: `${reserved} seats reserved but only ${state.seats} to fill.`,
    });
  }

  state.groups.forEach((g, i) => {
    if (g.minSeats > g.candidates) {
      issues.push({
        level: "error",
        field: `group:${i}:reserved`,
        message: `${g.name} reserves ${g.minSeats} seats but only ${g.candidates} candidates are standing.`,
      });
    }
    if (!g.name.trim()) {
      issues.push({
        level: "error",
        field: `group:${i}:name`,
        message: "Every group needs a name.",
      });
    }
  });

  if (voters < 1) {
    issues.push({
      level: "error",
      field: "voters",
      message: "No voters.",
    });
  }

  // --- warnings -----------------------------------------------------------
  if (!state.selfVoting) {
    const shareTotal = state.groups.reduce((s, g) => s + g.voterShare, 0);
    if (shareTotal <= 0) {
      issues.push({
        level: "warning",
        message:
          "Every group has a zero share of the electorate, so voters are spread evenly across the groups.",
      });
    }
  }

  state.groups.forEach((g, i) => {
    if (g.candidates === 0) {
      issues.push({
        level: "warning",
        field: `group:${i}:candidates`,
        message: `${g.name} has no candidates standing, so it cannot win a seat.`,
      });
    }
  });

  if (reserved === 0 && state.groups.length > 1) {
    issues.push({
      level: "warning",
      message:
        "No seats are reserved, so this counts as ordinary STV. Set a floor on a group to see reserved seats take effect.",
    });
  }

  if (state.rankingDepth > total) {
    issues.push({
      level: "warning",
      field: "rankingDepth",
      message: `Voters cannot rank more than the ${total} candidates standing; the depth will be capped.`,
    });
  }

  if (!state.selfVoting && voters < state.seats) {
    issues.push({
      level: "warning",
      field: "voters",
      message: `Only ${voters} voters for ${state.seats} seats. The count will work, but the result will be dominated by tie-breaking.`,
    });
  }

  // A very shallow ballot leaves most votes exhausted before the seats fill.
  if (total > 0 && state.rankingDepth < state.seats) {
    issues.push({
      level: "warning",
      field: "rankingDepth",
      message: `Voters rank only ${state.rankingDepth} of ${total} candidates for ${state.seats} seats, so many ballots will exhaust before the last seats are filled.`,
    });
  }

  return issues;
}

export const hasErrors = (issues: Issue[]) =>
  issues.some((i) => i.level === "error");

export const issuesFor = (issues: Issue[], field: string) =>
  issues.filter((i) => i.field === field);
