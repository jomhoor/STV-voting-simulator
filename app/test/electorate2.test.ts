import { describe, expect, it } from "vitest";
import { breadth, divergence } from "../src/analysis/breadth";
import { ballotPicture } from "../src/analysis/picture";
import { generateElectorate } from "../src/sim/generate";
import type { SimConfig } from "../src/sim/generate";
import { stv } from "../src/stv/stv";

/**
 * The three things an internal election needs that a public one does not:
 * candidates who vote in their own contest, parties that agree on a running
 * order rather than merely on a side, and a way to see which preferences the
 * count actually spent.
 */

function config(over: Partial<SimConfig> = {}): SimConfig {
  return {
    voters: 60,
    seats: 8,
    groups: [
      { id: "a", name: "A", code: "A", candidates: 8, minSeats: 0, voterShare: 0.4, loyalty: 0.8 },
      { id: "b", name: "B", code: "B", candidates: 8, minSeats: 0, voterShare: 0.4, loyalty: 0.8 },
      { id: "i", name: "I", code: "I", candidates: 8, minSeats: 0, voterShare: 0.2, loyalty: 0 },
    ],
    blocLoyalty: 0.5,
    qualitySpread: 0.5,
    rankingDepth: 10,
    seed: 77,
    ...over,
  };
}

describe("candidates voting in their own election", () => {
  it("puts every candidate first on their own ballot", () => {
    const e = generateElectorate(config({ candidatesVote: true }));
    const M = e.candidates.length;
    for (let i = 0; i < M; i++) expect(e.ballots[i][i]).toBe(1);
  });

  it("leaves the remaining voters as ordinary members", () => {
    const e = generateElectorate(config({ voters: 60, candidatesVote: true }));
    const M = e.candidates.length;
    expect(e.ballots).toHaveLength(60);
    // Nobody past the candidates is forced to rank a particular person first.
    const forced = e.ballots.slice(M).filter((row, k) => row[M + k] === 1);
    expect(forced).toHaveLength(0);
  });

  it("puts each candidate-voter in their own group", () => {
    const e = generateElectorate(config({ candidatesVote: true }));
    const M = e.candidates.length;
    for (let i = 0; i < M; i++) {
      expect(e.voterGroup[i]).toBe(e.candidateGroup[i]);
    }
  });

  it("refuses an electorate smaller than the field", () => {
    expect(() =>
      generateElectorate(config({ voters: 10, candidatesVote: true }))
    ).toThrow(/cannot be fewer voters than candidates/);
  });

  it("is the same as self-voting when nobody else votes", () => {
    const M = 24;
    const a = generateElectorate(config({ selfVoting: true }));
    const b = generateElectorate(config({ voters: M, candidatesVote: true }));
    expect(a.ballots).toEqual(b.ballots);
  });

  it("changes the count, so it is not a cosmetic setting", () => {
    const plain = generateElectorate(config());
    const withCands = generateElectorate(config({ candidatesVote: true }));
    expect(withCands.ballots).not.toEqual(plain.ballots);
  });

  it("commits a losing candidate's own vote to being spent elsewhere", () => {
    // Every candidate holds their own first preference. Those who are not
    // elected must see that weight move past rank one, which puts a ceiling on
    // how much of the electorate can ever be spent at first preference.
    const cfg = config({ candidatesVote: true });
    const e = generateElectorate(cfg);
    const M = e.candidates.length;
    const r = stv(e.ballots, e.candidates, {
      nseats: cfg.seats,
      ties: "o",
      seed: 1,
      invalidPartial: true,
    });
    const losers = M - cfg.seats;
    const ceiling = (cfg.voters - losers) / cfg.voters;
    expect(r.rankEffect.usedAtRank[0] / r.rankEffect.total).toBeLessThanOrEqual(
      ceiling + 1e-9
    );
  });
});

describe("slate discipline", () => {
  const withSlate = (s: number) =>
    config({
      candidatesVote: true,
      groups: config().groups.map((g) => ({ ...g, slate: g.loyalty ? s : 0 })),
    });

  it("makes a group's voters agree on the order, not just the side", () => {
    const loose = generateElectorate(withSlate(0));
    const tight = generateElectorate(withSlate(1));
    // Within group A, count how many of its voters agree on which of its
    // candidates they rank highest.
    const topOfOwnGroup = (e: ReturnType<typeof generateElectorate>) => {
      const counts = new Map<number, number>();
      e.voterGroup.forEach((g, v) => {
        if (g !== 0) return;
        let best = -1;
        let bestRank = Infinity;
        e.groups[0].members.forEach((c) => {
          const r = e.ballots[v][c];
          if (r > 0 && r < bestRank) [best, bestRank] = [c, r];
        });
        if (best >= 0) counts.set(best, (counts.get(best) ?? 0) + 1);
      });
      return Math.max(...counts.values());
    };
    expect(topOfOwnGroup(tight)).toBeGreaterThan(topOfOwnGroup(loose));
  });

  it("does not reach outside the group that declared it", () => {
    // A slate is a running order the group agreed on, so it must not change how
    // its voters rank anyone else's candidates.
    const e0 = generateElectorate(withSlate(0));
    const e1 = generateElectorate(withSlate(1));
    const other = e0.groups[2].members; // the independents, slate 0 throughout
    const orderAmong = (e: ReturnType<typeof generateElectorate>, v: number) =>
      [...other].sort((a, b) => {
        const ra = e.ballots[v][a] || Infinity;
        const rb = e.ballots[v][b] || Infinity;
        return ra - rb;
      });
    const aVoter = e0.voterGroup.findIndex((g) => g === 0);
    expect(orderAmong(e1, aVoter)).toEqual(orderAmong(e0, aVoter));
  });

  it("is absent by default, so old configurations are unchanged", () => {
    const e = generateElectorate(config({ candidatesVote: true }));
    const same = generateElectorate(
      config({
        candidatesVote: true,
        groups: config().groups.map((g) => ({ ...g, slate: 0 })),
      })
    );
    expect(e.ballots).toEqual(same.ballots);
  });
});

describe("which preferences the count spent", () => {
  const e = generateElectorate(config({ candidatesVote: true }));
  const r = stv(e.ballots, e.candidates, {
    nseats: 8,
    ties: "o",
    seed: 1,
    invalidPartial: true,
  });

  it("accounts for every ballot exactly once", () => {
    const spent = r.rankEffect.usedAtRank.reduce((s, x) => s + x, 0);
    expect(spent + r.rankEffect.neverUsed).toBeCloseTo(r.rankEffect.total, 6);
    expect(r.rankEffect.total).toBe(r.validBallots);
  });

  it("never spends more than the seats could absorb", () => {
    const spent = r.rankEffect.usedAtRank.reduce((s, x) => s + x, 0);
    expect(spent).toBeLessThanOrEqual(8 * r.quotaAtStart + 1e-6);
  });

  it("attributes nothing beyond the depth voters were allowed", () => {
    for (let i = 10; i < r.rankEffect.usedAtRank.length; i++) {
      expect(r.rankEffect.usedAtRank[i]).toBe(0);
    }
  });

  it("spends everything at rank one when there is no rank two", () => {
    // Every voter names exactly one candidate. Surplus still transfers, but a
    // ballot with nowhere to go exhausts rather than being spent deeper, so all
    // spending must sit at the first preference.
    const solo = generateElectorate(
      config({
        seats: 8,
        voters: 40,
        rankingDepth: 1,
        groups: [
          { id: "a", name: "A", code: "A", candidates: 8, minSeats: 0, voterShare: 1, loyalty: 0 },
        ],
      })
    );
    const out = stv(solo.ballots, solo.candidates, {
      nseats: 8,
      ties: "o",
      seed: 1,
      invalidPartial: true,
    });
    const spent = out.rankEffect.usedAtRank.reduce((s, x) => s + x, 0);
    expect(out.rankEffect.usedAtRank[0]).toBeCloseTo(spent, 6);
    expect(out.rankEffect.usedAtRank.slice(1).every((x) => x === 0)).toBe(true);
  });

  it("spends deeper than rank one as soon as surpluses have somewhere to go", () => {
    // The same field with room to express a second choice: part of every
    // surplus now elects someone at a later preference.
    const deep = generateElectorate(
      config({
        seats: 8,
        voters: 40,
        rankingDepth: 4,
        groups: [
          { id: "a", name: "A", code: "A", candidates: 8, minSeats: 0, voterShare: 1, loyalty: 0 },
        ],
      })
    );
    const out = stv(deep.ballots, deep.candidates, {
      nseats: 8,
      ties: "o",
      seed: 1,
      invalidPartial: true,
    });
    expect(out.rankEffect.usedAtRank[1]).toBeGreaterThan(0);
  });
});

describe("the commission's breadth measure, applied to ballots", () => {
  const e = generateElectorate(config({ candidatesVote: true, rankingDepth: 12 }));
  const b = breadth(e.ballots, 8);

  it("counts only names inside the first `seats` places", () => {
    const M = e.candidates.length;
    const byHand = new Array(M).fill(0);
    e.ballots.forEach((row) =>
      row.forEach((rank, j) => {
        if (rank > 0 && rank <= 8) byHand[j]++;
      })
    );
    b.percent.forEach((p, j) =>
      expect(p).toBeCloseTo((byHand[j] / e.ballots.length) * 100, 6)
    );
  });

  it("elects exactly the seats it is asked for", () => {
    expect(b.pluralityWinners).toHaveLength(8);
    expect(new Set(b.pluralityWinners).size).toBe(8);
  });

  it("cannot interleave the two methods' exclusive winners", () => {
    // Plurality takes the top `seats` by this very score, so anyone it elects
    // outranks anyone it does not. The separation is a definition, and the test
    // exists to stop it being reported as a finding.
    const r = stv(e.ballots, e.candidates, {
      nseats: 8,
      ties: "o",
      seed: 1,
      invalidPartial: true,
    });
    const d = divergence(r.elected, b);
    if (d.transferableOnlyRange && d.pluralityOnlyRange) {
      expect(d.pluralityOnlyRange[0]).toBeGreaterThanOrEqual(
        d.transferableOnlyRange[1]
      );
    }
    expect(d.both.length + d.transferableOnly.length).toBe(8);
    expect(d.transferableOnly).toHaveLength(d.pluralityOnly.length);
  });

  it("agrees with the ballot picture on how deep voters ranked", () => {
    const p = ballotPicture(e);
    const namesPerBallot = b.percent.reduce((s, x) => s + x, 0) / 100;
    // Depth 12 but only the first 8 places count towards breadth.
    expect(p.meanDepth).toBeCloseTo(12, 6);
    expect(namesPerBallot).toBeCloseTo(8, 6);
  });
});
