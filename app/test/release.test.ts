import { describe, expect, it } from "vitest";
import { canonicalise, sha256Hex, toBlt, uniqueness } from "../src/export/release";
import { parseBallots } from "../src/import/parse";
import { stv } from "../src/stv/stv";
import { generateElectorate } from "../src/sim/generate";
import { defaultConfig } from "../src/sim/generate";

const CANDIDATES = ["A", "B", "C"];

describe("canonical form", () => {
  it("merges identical ballots into one weighted line", () => {
    const lines = canonicalise([
      [1, 2, 0],
      [1, 2, 0],
      [2, 1, 0],
    ]);
    expect(lines).toEqual([
      { prefs: [1, 2], weight: 2 },
      { prefs: [2, 1], weight: 1 },
    ]);
  });

  it("does not depend on the order the ballots arrived in", () => {
    const a = canonicalise([
      [1, 2, 3],
      [3, 1, 2],
      [2, 3, 1],
    ]);
    const b = canonicalise([
      [2, 3, 1],
      [1, 2, 3],
      [3, 1, 2],
    ]);
    expect(a).toEqual(b);
  });

  it("drops ballots that rank nobody", () => {
    expect(canonicalise([[0, 0, 0], [1, 0, 0]])).toEqual([
      { prefs: [1], weight: 1 },
    ]);
  });

  it("sorts a prefix before the ballot that extends it", () => {
    const lines = canonicalise([
      [1, 2, 3],
      [1, 0, 0],
    ]);
    expect(lines.map((l) => l.prefs)).toEqual([[1], [1, 2, 3]]);
  });
});

describe("the published file", () => {
  it("reads back through the app's own reader, unchanged", () => {
    const ballots = [
      [1, 2, 3],
      [1, 2, 3],
      [2, 1, 0],
      [0, 0, 1],
    ];
    const file = toBlt(ballots, CANDIDATES, { seats: 2, title: "Test" });
    const back = parseBallots(file);

    expect(back.format).toBe("blt");
    expect(back.seats).toBe(2);
    expect(back.title).toBe("Test");
    expect(back.candidates).toEqual(CANDIDATES);
    expect(back.ballots).toHaveLength(4);
    // The same multiset of ballots, whatever order they come back in.
    expect(canonicalise(back.ballots)).toEqual(canonicalise(ballots));
  });

  it("survives a full 72-candidate election unchanged", () => {
    const electorate = generateElectorate(defaultConfig());
    const file = toBlt(electorate.ballots, electorate.candidates, {
      seats: 12,
      title: "Round trip",
    });
    const back = parseBallots(file);
    expect(back.candidates).toEqual(electorate.candidates);
    expect(canonicalise(back.ballots)).toEqual(
      canonicalise(electorate.ballots)
    );
  });

  it("carries the withdrawals, so a re-count agrees with the published one", () => {
    const lists = [
      [0, 1, 2, 3],
      [3, 0, 1, 2],
      [1, 3, 2, 0],
      [2, 1, 0, 3],
    ];
    const ballots = lists.map((prefs) => {
      const row = [0, 0, 0, 0];
      prefs.forEach((c, i) => (row[c] = i + 1));
      return row;
    });
    const names = ["A", "B", "C", "D"];
    const withdrawn = [3];

    const original = stv(ballots, names, { nseats: 2, withdrawn, seed: 11 });

    // Publish, then count the published file the way a member would: read it,
    // take the withdrawals it declares, run it.
    const file = toBlt(ballots, names, { seats: 2, withdrawn, title: "R" });
    const back = parseBallots(file);
    expect(back.withdrawn).toEqual(withdrawn);

    const recount = stv(back.ballots, back.candidates, {
      nseats: back.seats!,
      withdrawn: back.withdrawn,
      seed: 11,
    });
    expect(recount.elected.map((c) => back.candidates[c])).toEqual(
      original.elected.map((c) => names[c])
    );
  });

  it("would diverge if the withdrawals were left out — which is why they are in", () => {
    const ballots = [
      [1, 2, 3],
      [1, 2, 3],
      [2, 1, 3],
    ];
    const names = ["A", "B", "C"];
    const withDrawn = stv(ballots, names, { nseats: 1, withdrawn: [0], seed: 2 });
    const without = stv(ballots, names, { nseats: 1, seed: 2 });
    expect(withDrawn.elected).not.toEqual(without.elected);
  });

  it("writes the provenance as comments the reader ignores", () => {
    const file = toBlt([[1, 2, 0]], CANDIDATES, {
      seats: 1,
      provenance: ["Seats: 1", "Tie-breaking: o, draw seed 1234"],
    });
    expect(file.startsWith("# Seats: 1")).toBe(true);
    expect(parseBallots(file).candidates).toEqual(CANDIDATES);
  });

  it("is byte-identical whatever order the ballots were received in", async () => {
    const one = toBlt([[1, 2, 3], [2, 1, 3], [1, 2, 3]], CANDIDATES, {
      seats: 2,
    });
    const two = toBlt([[1, 2, 3], [1, 2, 3], [2, 1, 3]], CANDIDATES, {
      seats: 2,
    });
    expect(one).toBe(two);
    expect(await sha256Hex(one)).toBe(await sha256Hex(two));
  });
});

describe("uniqueness", () => {
  it("counts the ballots that no other voter cast", () => {
    const u = uniqueness([
      [1, 2, 0],
      [1, 2, 0],
      [2, 1, 0],
    ]);
    expect(u.ballots).toBe(3);
    expect(u.distinct).toBe(2);
    expect(u.unique).toBe(1);
    expect(u.largestGroup).toBe(2);
  });

  it("finds a deep ranking of a large field to be almost entirely unique", () => {
    // The reason the publication decision is not free: with 72 candidates
    // ranked 10 deep, practically every ballot identifies its voter.
    const electorate = generateElectorate(defaultConfig());
    const u = uniqueness(electorate.ballots);
    expect(u.uniqueShare).toBeGreaterThan(0.9);
  });
});
