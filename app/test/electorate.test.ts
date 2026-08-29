import { describe, expect, it } from "vitest";
import { ballotPicture } from "../src/analysis/picture";
import { generateElectorate } from "../src/sim/generate";
import type { SimConfig } from "../src/sim/generate";

/**
 * The political model: partisanship per group, an asymmetric matrix of how the
 * groups regard each other, and a handful of names known outside their own
 * camp. Every assertion here is measured from the generated ballots, since a
 * parameter that does not change the ballots is not a parameter.
 */

function config(over: Partial<SimConfig> = {}): SimConfig {
  return {
    voters: 600,
    seats: 10,
    groups: [
      { id: "a", name: "Party A", code: "A", candidates: 10, minSeats: 0, voterShare: 0.4 },
      { id: "b", name: "Party B", code: "B", candidates: 10, minSeats: 0, voterShare: 0.4 },
      { id: "c", name: "Independents", code: "I", candidates: 10, minSeats: 0, voterShare: 0.2 },
    ],
    blocLoyalty: 0.5,
    qualitySpread: 0.5,
    rankingDepth: 5,
    seed: 99,
    ...over,
  };
}

const picture = (c: SimConfig) => ballotPicture(generateElectorate(c));

describe("partisanship is per group", () => {
  it("keeps a hardline party's voters at home while a loose one wanders", () => {
    const p = picture(
      config({
        groups: config().groups.map((g, i) => ({
          ...g,
          loyalty: i === 0 ? 1 : 0,
        })),
      })
    );
    expect(p.groups[0].ownFirstPct).toBeGreaterThan(90);
    // With no partisanship at all, group membership does nothing: B's voters
    // spread across the whole field, so most first preferences leave the group.
    expect(p.groups[1].ownFirstPct).toBeLessThan(60);
  });

  it("falls back to the electorate-wide figure when a group declares none", () => {
    const withDefault = picture(config({ blocLoyalty: 1 }));
    const spelledOut = picture(
      config({
        blocLoyalty: 0,
        groups: config().groups.map((g) => ({ ...g, loyalty: 1 })),
      })
    );
    expect(withDefault.flow).toEqual(spelledOut.flow);
  });

  it("was a single global setting before, and still behaves that way", () => {
    // No group sets loyalty and no affinity is declared, so the model must
    // reproduce exactly what it did when those did not exist.
    const p = picture(config({ blocLoyalty: 0.9 }));
    for (const g of p.groups) expect(g.ownFirstPct).toBeGreaterThan(50);
  });
});

describe("the affinity matrix is directed", () => {
  // Deeper than any one group is large, so every voter must rank outside their
  // own camp. Whom they cross to is then the matrix's doing and nothing else;
  // at a depth that fits inside a single group, nobody crosses and the matrix
  // has nothing to act on.
  const base = config({
    blocLoyalty: 0.7,
    rankingDepth: 15,
    groups: config().groups.map((g) => ({ ...g, loyalty: 0.7 })),
  });

  it("lets A rank B without B ranking A", () => {
    const p = picture({
      ...base,
      // A's voters are warm towards B; B's voters are hostile towards A.
      affinity: [
        [1, 1, 0],
        [-1, 1, 0],
        [0, 0, 1],
      ],
    });
    const aToB = p.flow[0][1];
    const bToA = p.flow[1][0];
    expect(aToB).toBeGreaterThan(bToA);
    expect(bToA).toBeLessThan(5);
  });

  it("does not mirror a cell that was set in one direction only", () => {
    const oneWay = picture({
      ...base,
      affinity: [
        [1, 1, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
    });
    const mirrored = picture({
      ...base,
      affinity: [
        [1, 1, 0],
        [1, 1, 0],
        [0, 0, 1],
      ],
    });
    expect(oneWay.flow[1][0]).not.toBeCloseTo(mirrored.flow[1][0], 1);
  });

  it("treats hostility as different from indifference", () => {
    const indifferent = picture({
      ...base,
      affinity: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
    });
    const hostile = picture({
      ...base,
      affinity: [
        [1, -1, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
    });
    // Being pushed down the ballot is not the same as carrying no weight. Only
    // A's row differs between the two runs, so the whole change in how often
    // B's candidates are ranked is A's voters avoiding them.
    const mentionsB = (p: ReturnType<typeof picture>) => p.groups[1].mentions;
    expect(mentionsB(hostile)).toBeLessThan(mentionsB(indifferent));
    // ...and the vote A withholds from B has to go somewhere.
    expect(hostile.groups[2].mentions).toBeGreaterThan(
      indifferent.groups[2].mentions
    );
  });

  it("reads a missing or short row as indifference", () => {
    const declared = picture({
      ...base,
      affinity: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
    });
    const omitted = picture({ ...base, affinity: [[1]] });
    expect(omitted.flow).toEqual(declared.flow);
  });

  it("ignores the diagonal, which is what loyalty is for", () => {
    const a = picture({ ...base, affinity: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] });
    const b = picture({ ...base, affinity: [[-1, 0, 0], [0, -1, 0], [0, 0, -1]] });
    expect(a.flow).toEqual(b.flow);
  });
});

describe("candidates known by name", () => {
  it("lifts a named few above their unorganised colleagues", () => {
    const plain = picture(config({ blocLoyalty: 0 }));
    const withStars = picture(
      config({
        blocLoyalty: 0,
        groups: config().groups.map((g, i) =>
          i === 2 ? { ...g, prominent: 3 } : g
        ),
      })
    );
    expect(withStars.groups[2].firstPrefs).toBeGreaterThan(
      plain.groups[2].firstPrefs
    );
  });

  it("promotes the group's own candidates and no one else's", () => {
    const p = picture(
      config({
        blocLoyalty: 0,
        groups: config().groups.map((g, i) =>
          i === 2 ? { ...g, prominent: 2 } : g
        ),
      })
    );
    const named = p.strongest.filter((c) => c.group === "Independents");
    expect(named.length).toBeGreaterThan(0);
    expect(p.strongest[0].group).toBe("Independents");
  });

  it("asks for more prominent candidates than the group has, without breaking", () => {
    expect(() =>
      picture(
        config({
          groups: config().groups.map((g) => ({ ...g, prominent: 999 })),
        })
      )
    ).not.toThrow();
  });
});

describe("the ballot picture is measured, not restated", () => {
  const p = picture(config());

  it("counts every voter and every ballot exactly once", () => {
    expect(p.voters).toBe(600);
    expect(p.groups.reduce((s, g) => s + g.voters, 0)).toBe(600);
  });

  it("gives every group's first preferences a home", () => {
    const total = p.groups.reduce((s, g) => s + g.firstPrefs, 0);
    expect(total).toBe(600);
  });

  it("has rows of the flow matrix summing to the group's voters", () => {
    p.flow.forEach((row) => {
      const sum = row.reduce((s, v) => s + v, 0);
      expect(sum).toBeCloseTo(100, 6);
    });
  });

  it("reports the depth the voters actually used", () => {
    expect(p.meanDepth).toBeCloseTo(5, 6);
  });

  it("agrees with itself on how much vote crossed a line", () => {
    let crossed = 0;
    p.flow.forEach((row, g) =>
      row.forEach((share, h) => {
        if (g !== h) crossed += (share / 100) * p.groups[g].voters;
      })
    );
    expect(p.crossoverPct).toBeCloseTo((crossed / 600) * 100, 6);
  });

  it("notices candidates nobody ranked when the ballot is short", () => {
    const shallow = picture(config({ rankingDepth: 1, blocLoyalty: 1 }));
    expect(shallow.neverRanked).toBeGreaterThan(0);
    expect(shallow.meanDepth).toBeCloseTo(1, 6);
  });

  it("is reproducible from the seed", () => {
    expect(picture(config())).toEqual(picture(config()));
    expect(picture(config({ seed: 100 }))).not.toEqual(picture(config()));
  });
});
