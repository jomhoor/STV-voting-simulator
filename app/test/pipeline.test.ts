import { describe, expect, it } from "vitest";
import { sweep } from "../src/analysis/sweep";
import { canonicalise, toBlt, uniqueness } from "../src/export/release";
import { checkImport, resolveWithdrawn } from "../src/import/check";
import { parseGroupPlan } from "../src/import/groups";
import { parseBallots } from "../src/import/parse";
import { stv } from "../src/stv/stv";
import {
  CANDIDATE_IDS,
  SEATS,
  buildBallots,
} from "./fixtures/election";

/**
 * The whole chain on a realistic election, in the order the app performs it:
 * publish a ballot file, read it back, gate it, count it, sweep the rules,
 * publish again, and re-count the publication.
 *
 * The unit tests cover each step; this covers the joins between them, which is
 * where a system like this actually breaks.
 */

const ballots = buildBallots();
const file = toBlt(ballots, CANDIDATE_IDS, {
  seats: SEATS,
  title: "Synthetic test election",
});

/** A disjoint assignment: each candidate sits in exactly one group. */
const PLAN = [
  "Women (11): " +
    Array.from({ length: 19 }, (_, i) => `C${String(i + 8).padStart(2, "0")}`).join(", "),
  "Ethnicity A (2): C01, C02, C03, C27, C28, C29, C30, C31",
  "Ethnicity B (2): C04, C05, C32, C33, C34, C35",
  "Ethnicity C (2): C06, C07",
  "Orientation X (2): C36, C37, C38, C39, C40, C41",
  "Orientation Y (1): C42",
].join("\n");

describe("the whole chain", () => {
  it("reads a published file back with everything intact", () => {
    const parsed = parseBallots(file);
    expect(parsed.format).toBe("blt");
    expect(parsed.seats).toBe(SEATS);
    expect(parsed.candidates).toEqual(CANDIDATE_IDS);
    expect(parsed.ballots).toHaveLength(400);
    expect(canonicalise(parsed.ballots)).toEqual(canonicalise(ballots));
  });

  it("accepts a disjoint plan and counts it", () => {
    const parsed = parseBallots(file);
    const plan = parseGroupPlan(PLAN, parsed.candidates);
    expect(plan.errors).toEqual([]);

    const issues = checkImport({
      parsed,
      seats: SEATS,
      plan,
      withdrawn: [],
      withdrawnErrors: [],
    });
    expect(issues.errors).toEqual([]);

    const result = stv(parsed.ballots, parsed.candidates, {
      nseats: SEATS,
      groups: plan.groups,
      ties: "o",
      seed: 1234,
      invalidPartial: true,
    });
    expect(result.elected).toHaveLength(SEATS);
    expect(new Set(result.elected).size).toBe(SEATS);
    // Every floor is met.
    for (const g of plan.groups) {
      expect(result.seatsByGroup[g.id]).toBeGreaterThanOrEqual(g.minSeats);
    }
  });

  it("rejects a plan that puts one candidate in two groups", () => {
    const parsed = parseBallots(file);
    const plan = parseGroupPlan(
      "Women (2): C01, C02\nEthnicity A (1): C01, C27",
      parsed.candidates
    );
    expect(plan.errors.join(" ")).toMatch(/only one reserved category/);
  });

  it("runs every rule variant without one of them failing", () => {
    const parsed = parseBallots(file);
    const plan = parseGroupPlan(PLAN, parsed.candidates);
    const report = sweep(parsed.ballots, parsed.candidates, {
      nseats: SEATS,
      groups: plan.groups,
      seed: 1234,
      invalidPartial: true,
    });
    expect(report.rows).toHaveLength(12);
    expect(report.rows.filter((r) => r.error)).toEqual([]);
    for (const row of report.rows) expect(row.elected).toHaveLength(SEATS);
  });

  it("re-counts its own publication to the same result", () => {
    const parsed = parseBallots(file);
    const plan = parseGroupPlan(PLAN, parsed.candidates);
    const w = resolveWithdrawn("C41, C55", parsed.candidates);
    expect(w.errors).toEqual([]);

    const opts = {
      nseats: SEATS,
      groups: plan.groups,
      withdrawn: w.withdrawn,
      ties: "o" as const,
      seed: 1234,
      invalidPartial: true,
    };
    const original = stv(parsed.ballots, parsed.candidates, opts);

    const published = toBlt(parsed.ballots, parsed.candidates, {
      seats: SEATS,
      withdrawn: w.withdrawn,
      title: "Synthetic test election",
    });
    const back = parseBallots(published);
    expect(back.withdrawn).toEqual(w.withdrawn);

    const recount = stv(back.ballots, back.candidates, {
      ...opts,
      withdrawn: back.withdrawn,
    });
    expect(recount.elected).toEqual(original.elected);
  });

  it("blocks a withdrawal that empties a reserved category", () => {
    const parsed = parseBallots(file);
    const plan = parseGroupPlan(PLAN, parsed.candidates);
    // C06 and C07 are the only Ethnicity C candidates and the floor is 2.
    const w = resolveWithdrawn("C07", parsed.candidates);
    const issues = checkImport({
      parsed,
      seats: SEATS,
      plan,
      withdrawn: w.withdrawn,
      withdrawnErrors: w.errors,
    });
    expect(issues.errors.join(" ")).toMatch(
      /Ethnicity C reserves 2 seats but only 1 of its candidates are still standing/
    );
  });

  it("reports that a deeply ranked field leaves no ballot anonymous", () => {
    const u = uniqueness(ballots);
    expect(u.ballots).toBe(400);
    expect(u.uniqueShare).toBe(1);
    expect(u.largestGroup).toBe(1);
  });
});

describe("a floor is a minimum, never a maximum", () => {
  const parsed = parseBallots(file);
  const groups = parseGroupPlan(PLAN, parsed.candidates).groups;
  const base = {
    nseats: SEATS,
    ties: "o" as const,
    seed: 1234,
    invalidPartial: true,
  };

  it("never leaves a group below what it wins unaided", () => {
    for (const g of groups) {
      const unaided = stv(parsed.ballots, parsed.candidates, {
        ...base,
        groups: groups.map((x) => ({ ...x, minSeats: 0 })),
      }).seatsByGroup[g.id];

      // Only this group carries a floor, so any change is down to that floor.
      const won = stv(parsed.ballots, parsed.candidates, {
        ...base,
        groups: groups.map((x) => ({
          ...x,
          minSeats: x.id === g.id ? g.minSeats : 0,
        })),
      }).seatsByGroup[g.id];

      expect(won).toBeGreaterThanOrEqual(Math.max(unaided, g.minSeats));
    }
  });

  it("holds at every floor the group could be given", () => {
    const x = groups.find((g) => g.name === "Orientation X")!;
    for (let floor = 0; floor <= x.members.length; floor++) {
      const won = stv(parsed.ballots, parsed.candidates, {
        ...base,
        groups: groups.map((g) => ({
          ...g,
          minSeats: g.id === x.id ? floor : 0,
        })),
      }).seatsByGroup[x.id];
      expect(won).toBeGreaterThanOrEqual(floor);
    }
  });
});
