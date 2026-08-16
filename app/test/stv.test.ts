import { describe, it, expect } from "vitest";
import { stv } from "../src/stv/stv";
import { orderedTiebreak } from "../src/stv/orderedTiebreak";
import type { StvResult } from "../src/stv/types";
import {
  foodBallots,
  foodCandidates,
  facultyBallots,
  facultyCandidates,
} from "./fixtures";

const names = (r: StvResult, idx: number[]) => idx.map((i) => r.candidates[i]);
const round = (x: number, d: number) => Number(x.toFixed(d));

/** Vote totals for one candidate across every count, rounded like the paper. */
const series = (r: StvResult, candidate: string, d: number) => {
  const j = r.candidates.indexOf(candidate);
  return r.counts.map((c) => round(c.votes[j], d));
};

describe("food_election (R Journal p. 679)", () => {
  const result = stv(foodBallots, foodCandidates, { nseats: 2 });

  it("elects Chocolate then Oranges", () => {
    expect(names(result, result.elected)).toEqual(["Chocolate", "Oranges"]);
  });

  it("eliminates Pears then Sweets", () => {
    expect(names(result, result.eliminated)).toEqual(["Pears", "Sweets"]);
  });

  it("reproduces the published quota sequence", () => {
    expect(result.counts.map((c) => round(c.quota, 3))).toEqual([
      6.668, 6.667, 6.667, 5.278,
    ]);
  });

  it("reproduces the published vote totals", () => {
    expect(series(result, "Oranges", 3)).toEqual([4, 4, 6, 6]);
    expect(series(result, "Strawberries", 3)).toEqual([1, 4.555, 4.555, 4.555]);
    // Sweets is eliminated at count 3, so the count-4 cell is empty in the
    // paper's table and zero here.
    expect(series(result, "Sweets", 3)).toEqual([1, 2.777, 2.777, 0]);
  });

  it("transfers 5.332 away from Chocolate on the first count", () => {
    const chocolate = result.candidates.indexOf("Chocolate");
    expect(round(result.counts[0].transfers[chocolate], 3)).toBe(-5.332);
  });
});

describe("faculty, 2 seats (R Journal p. 689)", () => {
  const result = stv(facultyBallots, facultyCandidates, { nseats: 2 });

  it("elects Nightingale then Gauss", () => {
    expect(names(result, result.elected)).toEqual(["Nightingale", "Gauss"]);
  });

  it("eliminates Cauchy then Poisson", () => {
    expect(names(result, result.eliminated)).toEqual(["Cauchy", "Poisson"]);
  });

  it("reproduces the published vote totals", () => {
    expect(series(result, "Gauss", 2)).toEqual([1, 2.33, 2.33, 3.67]);
    expect(series(result, "Laplace", 2)).toEqual([3, 3, 3, 3]);
    // Poisson is eliminated at count 3; the paper leaves the count-4 cell blank.
    expect(series(result, "Poisson", 2)).toEqual([1, 1.33, 1.33, 0]);
    expect(result.counts.map((c) => round(c.quota, 2))).toEqual([
      3.33, 3.33, 3.33, 3.33,
    ]);
  });
});

describe("faculty, 1 seat — tie-breaking (R Journal p. 693)", () => {
  const result = stv(facultyBallots, facultyCandidates, { nseats: 1 });

  it("elects Nightingale", () => {
    expect(names(result, result.elected)).toEqual(["Nightingale"]);
  });

  it("eliminates in the published order", () => {
    expect(names(result, result.eliminated)).toEqual([
      "Cauchy",
      "Poisson",
      "Gauss",
      "Laplace",
    ]);
  });

  it("breaks the count-2 Gauss/Poisson tie by the Ordered method (fo)", () => {
    const tie = result.ties.find((t) => t.count === 2);
    expect(tie).toBeDefined();
    expect(names(result, tie!.tied).sort()).toEqual(["Gauss", "Poisson"]);
    expect(result.candidates[tie!.chosen]).toBe("Poisson");
    expect(tie!.resolution).toBe("fo");
  });

  it("breaks the count-4 Laplace/Nightingale tie forwards (f)", () => {
    const tie = result.ties.find((t) => t.count === 4);
    expect(tie).toBeDefined();
    expect(names(result, tie!.tied).sort()).toEqual([
      "Laplace",
      "Nightingale",
    ]);
    expect(result.candidates[tie!.chosen]).toBe("Laplace");
    expect(tie!.resolution).toBe("f");
  });

  it("holds the quota at 5.001 throughout", () => {
    expect(result.counts.map((c) => round(c.quota, 3))).toEqual([
      5.001, 5.001, 5.001, 5.001, 5.001,
    ]);
  });
});

describe("ordered tie-break ranking (R Journal p. 693)", () => {
  const ordered = orderedTiebreak(facultyBallots, 5, 1234);

  it("matches the published ordered.tiebreak output", () => {
    // Cauchy 1, Gauss 3, Laplace 4, Nightingale 5, Poisson 2
    expect(ordered.rank).toEqual([1, 3, 4, 5, 2]);
  });

  it("needs no random sampling for this dataset", () => {
    expect(ordered.sampled).toEqual([false, false, false, false, false]);
  });

  it("counts second preferences as the paper describes", () => {
    // "Gauss had 7 second preferences, and Poisson had only 1"
    expect(ordered.prefCounts[1][1]).toBe(7);
    expect(ordered.prefCounts[4][1]).toBe(1);
  });
});

describe("reserved seats (R Journal p. 691)", () => {
  // "at least one French candidate must be selected"
  const french = { id: "fr", name: "French", members: [0, 2, 4], minSeats: 1 };
  const other = { id: "other", name: "Other", members: [1, 3], minSeats: 0 };
  const result = stv(facultyBallots, facultyCandidates, {
    nseats: 2,
    groups: [french, other],
  });

  it("elects Nightingale then Laplace", () => {
    expect(names(result, result.elected)).toEqual(["Nightingale", "Laplace"]);
  });

  it("eliminates Gauss despite him outpolling Cauchy and Poisson", () => {
    expect(names(result, result.eliminated)).toEqual(["Gauss"]);
    const count2 = result.counts[1];
    const [gauss, cauchy, poisson] = [1, 0, 4].map((j) => count2.votes[j]);
    expect(gauss).toBeGreaterThan(cauchy);
    expect(gauss).toBeGreaterThan(poisson);
  });

  it("explains why, via a recorded constraint", () => {
    const event = result.constraints.find(
      (e) => e.kind === "elimination-restricted-to-unelectable"
    );
    expect(event).toBeDefined();
    expect(names(result, event!.candidates)).toEqual(["Gauss"]);
  });

  it("reproduces the published vote totals", () => {
    expect(series(result, "Laplace", 2)).toEqual([3, 3, 4.67]);
    expect(series(result, "Poisson", 2)).toEqual([1, 1.33, 2]);
    expect(series(result, "Gauss", 2)).toEqual([1, 2.33, 0]);
  });

  it("meets the group floor", () => {
    expect(result.seatsByGroup.fr).toBe(1);
  });
});

describe("reserved seats — multi-group generalization", () => {
  // Three disjoint groups, floors summing to less than the seat count, so the
  // floors bind but still leave a free seat to be won on merit.
  const candidates = ["A1", "A2", "B1", "B2", "C1", "C2"];
  const groups = [
    { id: "a", name: "A", members: [0, 1], minSeats: 1 },
    { id: "b", name: "B", members: [2, 3], minSeats: 1 },
    { id: "c", name: "C", members: [4, 5], minSeats: 1 },
  ];
  // Nine voters who overwhelmingly favour group A, leaving B and C to be
  // carried entirely by their reserved minimums.
  const ballots = [
    [1, 2, 3, 4, 5, 6],
    [1, 2, 3, 4, 5, 6],
    [1, 2, 3, 4, 5, 6],
    [2, 1, 3, 4, 5, 6],
    [2, 1, 3, 4, 5, 6],
    [2, 1, 3, 4, 5, 6],
    [1, 2, 4, 3, 6, 5],
    [1, 2, 4, 3, 6, 5],
    [3, 4, 1, 2, 5, 6],
  ];

  const result = stv(ballots, candidates, { nseats: 4, groups });

  it("honours every floor", () => {
    expect(result.seatsByGroup.a).toBeGreaterThanOrEqual(1);
    expect(result.seatsByGroup.b).toBeGreaterThanOrEqual(1);
    expect(result.seatsByGroup.c).toBeGreaterThanOrEqual(1);
  });

  it("fills exactly the seats available", () => {
    expect(result.elected).toHaveLength(4);
  });

  it("lets the dominant group take the unreserved seat as well", () => {
    expect(result.seatsByGroup.a).toBe(2);
  });

  it("elects every candidate at most once", () => {
    expect(new Set(result.elected).size).toBe(result.elected.length);
  });
});

describe("guards", () => {
  it("rejects floors that exceed the seat count", () => {
    expect(() =>
      stv(facultyBallots, facultyCandidates, {
        nseats: 2,
        groups: [{ id: "x", name: "X", members: [0, 2, 4], minSeats: 3 }],
      })
    ).toThrow(/exceed available seats/);
  });

  it("rejects overlapping groups", () => {
    expect(() =>
      stv(facultyBallots, facultyCandidates, {
        nseats: 2,
        groups: [
          { id: "x", name: "X", members: [0, 1], minSeats: 1 },
          { id: "y", name: "Y", members: [1, 2], minSeats: 1 },
        ],
      })
    ).toThrow(/disjoint/);
  });

  it("rejects a floor larger than the group itself", () => {
    expect(() =>
      stv(facultyBallots, facultyCandidates, {
        nseats: 3,
        groups: [{ id: "x", name: "X", members: [0], minSeats: 2 }],
      })
    ).toThrow(/only 1 candidate/);
  });
});
