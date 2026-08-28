import { describe, expect, it } from "vitest";
import { parseGroupPlan } from "../src/import/groups";
import { ImportError, parseBallots } from "../src/import/parse";
import { sweep } from "../src/analysis/sweep";

/**
 * The BLT example from the OpenSTV/OpaVote documentation: four candidates, two
 * seats, four ballots.
 */
const BLT = `4 2 # candidates, seats
1 4 1 3 2 0
1 2 1 0
1 1 4 0
1 4 3 2 0
0
"Adam"
"Basil"
"Charlotte"
"Donald"
"Example council"
`;

describe("BLT", () => {
  it("reads candidates, seats and title", () => {
    const p = parseBallots(BLT);
    expect(p.format).toBe("blt");
    expect(p.seats).toBe(2);
    expect(p.title).toBe("Example council");
    expect(p.candidates).toEqual(["Adam", "Basil", "Charlotte", "Donald"]);
  });

  it("turns preference lists into the rank matrix the engine counts", () => {
    const p = parseBallots(BLT);
    // "1 4 1 3 2 0" ranks Donald 1st, Adam 2nd, Charlotte 3rd, Basil 4th.
    expect(p.ballots[0]).toEqual([2, 4, 3, 1]);
    expect(p.ballots[1]).toEqual([2, 1, 0, 0]);
    expect(p.ballots).toHaveLength(4);
  });

  it("expands a ballot weight into that many ballots", () => {
    const p = parseBallots(`2 1\n3 1 2 0\n1 2 0\n0\n"A"\n"B"\n`);
    expect(p.ballots).toHaveLength(4);
    expect(p.ballots.filter((b) => b[0] === 1)).toHaveLength(3);
  });

  it("drops ballots that rank nobody and says so", () => {
    const p = parseBallots(`2 1\n1 0\n1 1 2 0\n0\n"A"\n"B"\n`);
    expect(p.ballots).toHaveLength(1);
    expect(p.notes.join(" ")).toMatch(/ranked nobody/);
  });

  it("reports a ballot line that is not a list of numbers", () => {
    expect(() => parseBallots(`2 1\n1 one 0\n0\n"A"\n"B"\n`)).toThrow(
      /not a list of numbers/
    );
  });

  it("rejects an empty file", () => {
    expect(() => parseBallots("   \n")).toThrow(ImportError);
  });
});

describe("CSV", () => {
  it("reads a rank grid, one column per candidate", () => {
    const p = parseBallots(`Ann,Bo,Cy\n1,2,3\n2,1,\n,,1\n`);
    expect(p.format).toBe("rank-grid");
    expect(p.candidates).toEqual(["Ann", "Bo", "Cy"]);
    expect(p.ballots).toEqual([
      [1, 2, 3],
      [2, 1, 0],
      [0, 0, 1],
    ]);
  });

  it("reads a choice list, one column per rank", () => {
    const p = parseBallots(
      `Choice 1,Choice 2,Choice 3\nAnn,Bo,Cy\nBo,Ann,\nCy,,\n`
    );
    expect(p.format).toBe("choice-list");
    expect(p.candidates).toEqual(["Ann", "Bo", "Cy"]);
    expect(p.ballots[0]).toEqual([1, 2, 3]);
    expect(p.ballots[1]).toEqual([2, 1, 0]);
  });

  it("ignores columns that are not a ranked choice", () => {
    const p = parseBallots(
      `Timestamp,Choice 1,Choice 2\n2026-08-01,Ann,Bo\n2026-08-02,Bo,Ann\n`
    );
    expect(p.candidates).toEqual(["Ann", "Bo"]);
    expect(p.notes.join(" ")).toMatch(/Timestamp/);
  });

  it("closes the ranks up when a voter names someone twice", () => {
    const p = parseBallots(`Choice 1,Choice 2,Choice 3\nAnn,Ann,Bo\n`);
    expect(p.ballots[0]).toEqual([1, 2]);
    expect(p.notes.join(" ")).toMatch(/more than once/);
  });

  it("honours quoted fields containing commas", () => {
    const p = parseBallots(`Choice 1,Choice 2\n"Ng, Ann",Bo\n`);
    expect(p.candidates).toEqual(["Ng, Ann", "Bo"]);
  });
});

describe("reserved-seat plans", () => {
  const candidates = ["Ann", "Bo", "Cy", "Di"];

  it("reads a name, a floor and its members", () => {
    const plan = parseGroupPlan("Women (2): Ann, Di", candidates);
    expect(plan.errors).toEqual([]);
    expect(plan.groups[0].minSeats).toBe(2);
    expect(plan.groups[0].members).toEqual([0, 3]);
    expect(plan.unassigned).toEqual(["Bo", "Cy"]);
  });

  it("rejects a candidate placed in two groups", () => {
    const plan = parseGroupPlan("A (1): Ann\nB (1): Ann, Bo", candidates);
    expect(plan.errors.join(" ")).toMatch(/only one reserved category/);
  });

  it("rejects a name that is not standing", () => {
    const plan = parseGroupPlan("A (1): Zed", candidates);
    expect(plan.errors.join(" ")).toMatch(/not a candidate/);
  });

  it("rejects a floor larger than the group", () => {
    const plan = parseGroupPlan("A (3): Ann, Bo", candidates);
    expect(plan.errors.join(" ")).toMatch(/only 2 of its candidates/);
  });
});

describe("rule sweep", () => {
  it("counts the same ballots under every quota and tie-break rule", () => {
    const p = parseBallots(BLT);
    const report = sweep(p.ballots, p.candidates, { nseats: 2, seed: 1234 });
    // Two quotas x fixed/declining x three tie-break families.
    expect(report.rows).toHaveLength(12);
    for (const row of report.rows) {
      expect(row.error).toBeUndefined();
      expect(row.elected).toHaveLength(2);
    }
    expect(report.baseline.gained).toEqual([]);
  });

  it("reports how many distinct sets of winners the rules produce", () => {
    const p = parseBallots(BLT);
    const report = sweep(p.ballots, p.candidates, { nseats: 2, seed: 1234 });
    const distinct = new Set(report.rows.map((r) => r.elected.join(" ")));
    expect(report.distinctOutcomes).toBe(distinct.size);
    expect([...report.alwaysElected, ...report.contested].sort()).toEqual(
      [...new Set(report.rows.flatMap((r) => r.elected))].sort()
    );
  });

  it("honours a reserved-seat floor across every rule", () => {
    const p = parseBallots(BLT);
    const plan = parseGroupPlan("Bloc (1): Basil", p.candidates);
    const report = sweep(p.ballots, p.candidates, {
      nseats: 2,
      seed: 1234,
      groups: plan.groups,
    });
    for (const row of report.rows) {
      expect(row.error).toBeUndefined();
      expect(row.elected).toContain("Basil");
    }
  });
});
