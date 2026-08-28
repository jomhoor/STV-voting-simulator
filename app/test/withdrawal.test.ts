import { describe, expect, it } from "vitest";
import { stv } from "../src/stv/stv";
import type { Ballots } from "../src/stv/types";

const NAMES = ["A", "B", "C", "D"];

/** Ballots given as preference lists, which is how a person reads them. */
function ballots(lists: number[][], n = NAMES.length): Ballots {
  return lists.map((prefs) => {
    const row = new Array<number>(n).fill(0);
    prefs.forEach((c, i) => (row[c] = i + 1));
    return row;
  });
}

describe("withdrawal", () => {
  it("passes the vote to the next preference, not to nobody", () => {
    // Every voter puts A first and B second. Withdrawing A must hand those
    // votes to B, not exhaust the ballots.
    const result = stv(ballots([[0, 1], [0, 1], [0, 1]]), NAMES, {
      nseats: 1,
      withdrawn: [0],
      seed: 1,
    });
    expect(result.elected.map((c) => NAMES[c])).toEqual(["B"]);
    expect(result.withdrawn).toEqual([0]);
  });

  it("closes the ranks up rather than leaving a gap", () => {
    // 1:A 2:W 3:B must count as 1:A 2:B. If the gap were left, the ballot
    // would be malformed and rejected; if the rank were kept, B would be
    // reached one transfer later than it should be.
    const result = stv(ballots([[0, 2, 1], [0, 2, 1]]), NAMES, {
      nseats: 2,
      withdrawn: [2],
      seed: 1,
    });
    expect(result.invalidBallots).toEqual([]);
    expect(result.elected.map((c) => NAMES[c]).sort()).toEqual(["A", "B"]);
  });

  it("gives the same result as an election the candidate never entered", () => {
    // The strongest statement of what withdrawal means: striking a candidate
    // is equivalent to their never having stood.
    const lists = [
      [0, 1, 2, 3],
      [1, 0, 3, 2],
      [2, 1, 0, 3],
      [3, 2, 1, 0],
      [0, 2, 3, 1],
    ];
    const withDrawn = stv(ballots(lists), NAMES, {
      nseats: 2,
      withdrawn: [3],
      seed: 7,
    });

    // The same election rewritten by hand with D removed altogether.
    const threeNames = ["A", "B", "C"];
    const rewritten = lists.map((l) => l.filter((c) => c !== 3));
    const never = stv(ballots(rewritten, 3), threeNames, {
      nseats: 2,
      seed: 7,
    });

    expect(withDrawn.elected.map((c) => NAMES[c])).toEqual(
      never.elected.map((c) => threeNames[c])
    );
    expect(withDrawn.quotaAtStart).toBeCloseTo(never.quotaAtStart, 9);
  });

  it("never elects or eliminates a withdrawn candidate", () => {
    const result = stv(
      ballots([[3, 0, 1, 2], [3, 1, 0, 2], [3, 2, 1, 0]]),
      NAMES,
      { nseats: 2, withdrawn: [3], seed: 3 }
    );
    expect(result.elected).not.toContain(3);
    expect(result.eliminated).not.toContain(3);
    // Their column stays empty through every count.
    for (const row of result.counts) expect(row.votes[3]).toBe(0);
  });

  it("counts ballots left with nothing to say", () => {
    const result = stv(ballots([[3], [0, 1], [1, 0]]), NAMES, {
      nseats: 1,
      withdrawn: [3],
      seed: 1,
    });
    expect(result.emptiedByWithdrawal).toBe(1);
  });

  it("refuses an election where every ballot is emptied", () => {
    expect(() =>
      stv(ballots([[3], [3]]), NAMES, { nseats: 1, withdrawn: [3], seed: 1 })
    ).toThrow(/nothing left to count/);
  });

  it("counts only standing candidates against the seats", () => {
    expect(() =>
      stv(ballots([[0, 1, 2, 3]]), NAMES, {
        nseats: 3,
        withdrawn: [2, 3],
        seed: 1,
      })
    ).toThrow(/between 1 and 2 once 2 withdrawn candidates are removed/);
  });

  it("counts only standing candidates against a reserved-seat floor", () => {
    const groups = [
      { id: "g", name: "Bloc", members: [0, 1], minSeats: 2 },
      { id: "h", name: "Rest", members: [2, 3], minSeats: 0 },
    ];
    expect(() =>
      stv(ballots([[0, 1, 2, 3]]), NAMES, {
        nseats: 2,
        groups,
        withdrawn: [1],
        seed: 1,
      })
    ).toThrow(/only 1 candidates still standing/);
  });

  it("rejects an index that is not a candidate", () => {
    expect(() =>
      stv(ballots([[0, 1]]), NAMES, { nseats: 1, withdrawn: [9], seed: 1 })
    ).toThrow(/out of range/);
  });

  it("leaves the caller's ballots untouched", () => {
    const input = ballots([[0, 1, 2]]);
    const copy = input.map((r) => r.slice());
    stv(input, NAMES, { nseats: 1, withdrawn: [0], seed: 1 });
    expect(input).toEqual(copy);
  });

  it("changes nothing when nobody withdraws", () => {
    const lists = [[0, 1, 2, 3], [1, 2, 0, 3], [2, 0, 1, 3]];
    const plain = stv(ballots(lists), NAMES, { nseats: 2, seed: 5 });
    const empty = stv(ballots(lists), NAMES, {
      nseats: 2,
      seed: 5,
      withdrawn: [],
    });
    expect(empty.elected).toEqual(plain.elected);
    expect(empty.withdrawn).toEqual([]);
    expect(empty.emptiedByWithdrawal).toBe(0);
  });
});
