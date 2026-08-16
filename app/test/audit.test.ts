/**
 * Regression tests for the defects found in the correctness audit.
 * Each block names the finding it pins down.
 */
import { describe, it, expect } from "vitest";
import { stv } from "../src/stv/stv";
import { prepareBallots } from "../src/stv/ballots";
import { votesEqual, votesAtLeast, votesGreater } from "../src/stv/numeric";
import { Rng } from "../src/stv/rng";
import { generateElectorate } from "../src/sim/generate";
import type { SimConfig } from "../src/sim/generate";
import { facultyBallots, facultyCandidates } from "./fixtures";

describe("F1 — vote comparison is tolerant of floating-point rounding", () => {
  it("treats totals equal within rounding as tied", () => {
    expect(votesEqual(0.1 + 0.2, 0.3)).toBe(true);
    expect(votesEqual(1.4995000000000003, 1.4995000000000001)).toBe(true);
    expect(votesEqual(1.5, 1.6)).toBe(false);
  });

  it("keeps a quota reached only within rounding as reached", () => {
    expect(votesAtLeast(0.1 + 0.2, 0.3)).toBe(true);
    expect(votesAtLeast(0.29, 0.3)).toBe(false);
  });

  it("does not call rounding noise a real difference", () => {
    expect(votesGreater(0.1 + 0.2, 0.3)).toBe(false);
    expect(votesGreater(0.4, 0.3)).toBe(true);
  });

  it("routes every rounding-level tie through the tie-break rule", () => {
    // Sweep random elections; at each decision point (the maximum when
    // electing, the minimum when eliminating) find candidates tied to within
    // rounding but not bit-identical. Each must produce a recorded tie.
    let roundingTies = 0;
    let decidedByNoise = 0;

    for (let seed = 1; seed <= 1500; seed++) {
      const rng = new Rng(seed);
      const M = 4 + rng.int(4);
      const N = 5 + rng.int(10);
      const depth = 2 + rng.int(M - 1);
      const cands = Array.from({ length: M }, (_, i) => `C${i}`);
      const ballots = Array.from({ length: N }, () => {
        const order = rng.shuffle(Array.from({ length: M }, (_, i) => i));
        const b = new Array(M).fill(0);
        for (let k = 0; k < depth; k++) b[order[k]] = k + 1;
        return b;
      });

      let result;
      try {
        result = stv(ballots, cands, { nseats: 1 + rng.int(Math.max(1, M - 2)) });
      } catch {
        continue;
      }

      const removedAt = new Array<number>(M).fill(Infinity);
      for (const row of result.counts) {
        if (row.elected !== null) removedAt[row.elected] = row.count;
        if (row.eliminated !== null) removedAt[row.eliminated] = row.count;
      }

      for (const row of result.counts) {
        const electing = row.elected !== null;
        const hopefuls = Array.from({ length: M }, (_, i) => i).filter(
          (i) => removedAt[i] >= row.count
        );
        if (hopefuls.length < 2) continue;
        const vals = hopefuls.map((i) => row.votes[i]);
        const target = electing ? Math.max(...vals) : Math.min(...vals);
        const within = hopefuls.filter(
          (i) => Math.abs(row.votes[i] - target) < 1e-9
        );
        const exact = hopefuls.filter((i) => row.votes[i] === target);
        if (within.length < 2 || within.length === exact.length) continue;

        roundingTies++;
        if (!result.ties.some((t) => t.count === row.count)) decidedByNoise++;
      }
    }

    expect(roundingTies).toBeGreaterThan(0); // the scenario really does occur
    expect(decidedByNoise).toBe(0);
  });
});

describe("F2 — malformed ballots are rejected, not miscounted", () => {
  const cands = ["A", "B", "C"];

  it("rejects a ballot with a duplicated preference", () => {
    const audit = prepareBallots([[1, 1, 2]], 3);
    expect(audit.valid).toHaveLength(0);
    expect(audit.invalid[0].reason).toMatch(/preference 1 given to 2 candidates/);
  });

  it("rejects a ballot with a gap in the preferences", () => {
    // Ranks 1 and 3 are in range, but preference 2 was never given.
    const audit = prepareBallots([[1, 3, 0]], 3);
    expect(audit.valid).toHaveLength(0);
    expect(audit.invalid[0].reason).toMatch(/preference 2 skipped/);
  });

  it("rejects out-of-range and non-integer preferences", () => {
    expect(prepareBallots([[1, 99, 0]], 3).invalid).toHaveLength(1);
    expect(prepareBallots([[1, 2.5, 3]], 3).invalid).toHaveLength(1);
    expect(prepareBallots([[1, -1, 2]], 3).invalid).toHaveLength(1);
  });

  it("rejects an empty ballot", () => {
    expect(prepareBallots([[0, 0, 0]], 3).invalid[0].reason).toMatch(
      /no preferences/
    );
  });

  it("accepts well-formed partial rankings", () => {
    const audit = prepareBallots([[1, 2, 0], [2, 1, 3], [0, 0, 1]], 3);
    expect(audit.valid).toHaveLength(3);
    expect(audit.invalid).toHaveLength(0);
  });

  it("truncates to the valid prefix under invalidPartial", () => {
    // The reference's example: 1,2,3,4,4,6 is valid up to the third preference.
    const audit = prepareBallots([[1, 2, 3, 4, 4, 6]], 6, {
      invalidPartial: true,
    });
    expect(audit.valid[0]).toEqual([1, 2, 3, 0, 0, 0]);
    expect(audit.corrected).toHaveLength(1);
  });

  it("does not award a duplicated first preference to the earlier column", () => {
    // Before the fix this counted entirely for A and gave B nothing.
    const ballots = [[1, 1, 2], [1, 2, 3], [2, 1, 3]];
    const result = stv(ballots, cands, { nseats: 1 });
    expect(result.validBallots).toBe(2);
    expect(result.invalidBallots).toHaveLength(1);
    expect(result.counts[0].votes[0]).toBe(1);
    expect(result.counts[0].votes[1]).toBe(1);
  });

  it("reports rejected ballots on the result", () => {
    const result = stv([[1, 2, 3], [1, 1, 2], [2, 1, 3]], cands, { nseats: 1 });
    expect(result.validBallots).toBe(2);
    expect(result.invalidBallots[0].index).toBe(1);
  });

  it("throws when nothing valid is left to count", () => {
    expect(() => stv([[1, 1, 2], [0, 0, 0]], cands, { nseats: 1 })).toThrow(
      /No valid ballots/
    );
  });

  it("leaves valid elections unchanged", () => {
    const result = stv(facultyBallots, facultyCandidates, { nseats: 2 });
    expect(result.validBallots).toBe(10);
    expect(result.invalidBallots).toHaveLength(0);
  });
});

describe("F3 — reserved-seat interventions are reported only when material", () => {
  const config: SimConfig = {
    voters: 100,
    seats: 12,
    groups: [
      { id: "w", name: "Women", code: "W", candidates: 30, minSeats: 4, voterShare: 0.5 },
      { id: "m", name: "Men", code: "M", candidates: 30, minSeats: 0, voterShare: 0.4 },
      { id: "b", name: "Bloc", code: "B", candidates: 12, minSeats: 2, voterShare: 0.1 },
    ],
    blocLoyalty: 0.6,
    qualitySpread: 0.5,
    rankingDepth: 10,
    seed: 20260814,
  };

  const electorate = generateElectorate(config);
  const result = stv(electorate.ballots, electorate.candidates, {
    nseats: 12,
    groups: electorate.groups,
    seed: 1234,
  });

  it("only flags protection when the candidate was actually lowest", () => {
    const removedAt = new Array<number>(electorate.candidates.length).fill(Infinity);
    for (const row of result.counts) {
      if (row.elected !== null) removedAt[row.elected] = row.count;
      if (row.eliminated !== null) removedAt[row.eliminated] = row.count;
    }

    for (const event of result.constraints) {
      if (event.kind !== "elimination-protected") continue;
      const row = result.counts[event.count - 1];
      const hopefuls = removedAt
        .map((_, i) => i)
        .filter((i) => removedAt[i] >= event.count);
      const lowest = Math.min(...hopefuls.map((i) => row.votes[i]));
      // Every named candidate must genuinely have been on the lowest vote.
      for (const c of event.candidates) {
        expect(votesEqual(row.votes[c], lowest)).toBe(true);
      }
    }
  });

  it("still reports the interventions that did matter", () => {
    expect(result.constraints.length).toBeGreaterThan(0);
  });
});

describe("F4 — zero voter shares spread the electorate evenly", () => {
  it("does not dump every voter into one group", () => {
    const config: SimConfig = {
      voters: 300,
      seats: 6,
      groups: [
        { id: "a", name: "A", code: "A", candidates: 10, minSeats: 0, voterShare: 0 },
        { id: "b", name: "B", code: "B", candidates: 10, minSeats: 0, voterShare: 0 },
        { id: "c", name: "C", code: "C", candidates: 10, minSeats: 0, voterShare: 0 },
      ],
      blocLoyalty: 0.5,
      qualitySpread: 0.5,
      rankingDepth: 5,
      seed: 7,
    };
    const { voterGroup } = generateElectorate(config);
    const perGroup = [0, 1, 2].map((g) => voterGroup.filter((v) => v === g).length);
    for (const n of perGroup) expect(n).toBeGreaterThan(50);
  });
});

describe("F5 — a short count fails loudly", () => {
  it("fills exactly the seats asked for, or throws", () => {
    for (let seats = 1; seats <= 4; seats++) {
      const result = stv(facultyBallots, facultyCandidates, { nseats: seats });
      expect(result.elected).toHaveLength(seats);
    }
  });

  it("never returns a result below a group's reserved minimum", () => {
    const result = stv(facultyBallots, facultyCandidates, {
      nseats: 2,
      groups: [{ id: "fr", name: "French", members: [0, 2, 4], minSeats: 1 }],
    });
    expect(result.seatsByGroup.fr).toBeGreaterThanOrEqual(1);
  });
});

describe("D1 — a barred front-runner blocks the count, it does not pass the seat down", () => {
  // Differential case 526. Three candidates, two seats, both reserved for
  // {C1, C3}. C2 leads on votes but can never win.
  const cands = ["C1", "C2", "C3"];
  const ballots = [
    [2, 0, 1],
    [2, 1, 0],
    [0, 1, 0],
    [1, 0, 0],
    [0, 0, 1],
    [0, 0, 1],
    [2, 1, 0],
    [2, 1, 3],
  ];
  const groups = [{ id: "g", name: "G", members: [0, 2], minSeats: 2 }];
  const result = stv(ballots, cands, { nseats: 2, ties: "f", groups });

  it("eliminates the barred leader first rather than electing past them", () => {
    expect(result.counts[0].eliminated).not.toBeNull();
    expect(cands[result.counts[0].eliminated!]).toBe("C2");
  });

  it("matches the reference's election order", () => {
    // R: C1 then C3. Electing past the barred leader would give C3 then C1.
    expect(result.elected.map((i) => cands[i])).toEqual(["C1", "C3"]);
  });

  it("does not elect anyone on the count where the leader is barred", () => {
    expect(result.counts[0].elected).toBeNull();
    expect(result.constraints.some((e) => e.kind === "election-blocked")).toBe(
      false
    );
  });
});

describe("D2 — the reference's below-quota shortcut stays off", () => {
  const cands = ["C1", "C2", "C3"];
  // 10 ballots, 1 seat: firsts 4/3/3, quota 5.001 — nobody reaches it.
  const ballots = [
    [1, 2, 3], [1, 2, 3], [1, 3, 2], [1, 3, 2],
    [2, 1, 3], [2, 1, 3], [2, 3, 1],
    [3, 1, 2], [3, 1, 2], [3, 2, 1],
  ];
  const groups = [{ id: "g", name: "G", members: [0, 1, 2], minSeats: 1 }];

  it("by default runs the count out and elects on a real quota", () => {
    const r = stv(ballots, cands, { nseats: 1, groups });
    const winner = r.counts.find((c) => c.elected !== null)!;
    expect(winner.votes[winner.elected!]).toBeGreaterThanOrEqual(winner.quota);
    expect(r.counts.length).toBeGreaterThan(1);
  });

  it("reproduces the reference's below-quota election when asked to", () => {
    const r = stv(ballots, cands, {
      nseats: 1,
      groups,
      referenceGroupShortcut: true,
    });
    // R elects C1 on count 1 with 4.000 against a quota of 5.001.
    expect(r.counts).toHaveLength(1);
    expect(cands[r.elected[0]]).toBe("C1");
    expect(r.counts[0].votes[r.elected[0]]).toBeLessThan(r.counts[0].quota);
  });

  it("would break a floor if generalized to several groups", () => {
    // The reference rule elects the leading marked candidate without checking
    // which group's minimum is still outstanding, so with more than one group
    // it can starve a group that still needs seats.
    const config: SimConfig = {
      voters: 100,
      seats: 12,
      groups: [
        { id: "w", name: "Women", code: "W", candidates: 30, minSeats: 4, voterShare: 0.5 },
        { id: "m", name: "Men", code: "M", candidates: 30, minSeats: 3, voterShare: 0.4 },
        { id: "b", name: "Bloc", code: "B", candidates: 12, minSeats: 2, voterShare: 0.1 },
      ],
      blocLoyalty: 0.6,
      qualitySpread: 0.5,
      rankingDepth: 10,
      seed: 20260814,
    };
    const e = generateElectorate(config);
    const opts = { nseats: 12, groups: e.groups, seed: 1234 };

    // Paper-faithful: every floor met.
    const ok = stv(e.ballots, e.candidates, opts);
    for (const g of e.groups) {
      expect(ok.seatsByGroup[g.id]).toBeGreaterThanOrEqual(g.minSeats);
    }

    // Reference shortcut: the count cannot satisfy the floors and says so.
    expect(() =>
      stv(e.ballots, e.candidates, { ...opts, referenceGroupShortcut: true })
    ).toThrow(/below its reserved minimum/);
  });
});

describe("F6 / hygiene", () => {
  it("adds eps to the Hare quota, matching the reference", () => {
    const ballots = [[1, 2, 3], [1, 2, 3], [2, 1, 3], [3, 1, 2]];
    const result = stv(ballots, ["A", "B", "C"], { nseats: 2, quotaHare: true });
    expect(result.counts[0].quota).toBeCloseTo(4 / 2 + 0.001, 10);
  });

  it("does not alias the caller's candidate array into the result", () => {
    const names = ["A", "B", "C"];
    const result = stv([[1, 2, 3], [2, 1, 3]], names, { nseats: 1 });
    names[0] = "MUTATED";
    expect(result.candidates[0]).toBe("A");
  });

  it("does not mutate the ballots it is given", () => {
    const ballots = [[1, 2, 3], [2, 1, 3], [3, 1, 2]];
    const snapshot = JSON.stringify(ballots);
    stv(ballots, ["A", "B", "C"], { nseats: 2 });
    expect(JSON.stringify(ballots)).toBe(snapshot);
  });
});
