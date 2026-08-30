/**
 * The گروه سیاسی election, rebuilt in the simulator.
 *
 *   npx vite-node tools/political-group.ts
 *
 * The published data fixes four numbers: 114 voters, 72 candidates, 36 seats,
 * and 63% of the voters standing as candidates. Everything else — how many
 * tendencies there were, how disciplined each was, how they regarded one
 * another — is not in any public document, so it is declared here as an
 * assumption and can be argued with. The point of the exercise is not to
 * reproduce the result, which would prove nothing; it is to see whether a
 * plausible description of that room reproduces the *pattern* the count
 * showed: a two-to-three vote quota, a decision made almost entirely in the
 * first three preferences, and a third of the seats hanging on the method.
 */
import { breadth, divergence } from "../src/analysis/breadth";
import { ballotPicture } from "../src/analysis/picture";
import { generateElectorate } from "../src/sim/generate";
import type { GroupSpec, SimConfig } from "../src/sim/generate";
import { stv } from "../src/stv/stv";

const VOTERS = 114;
const SEATS = 36;

/** Assumed composition. Candidate counts sum to the 72 who actually stood. */
const GROUPS: GroupSpec[] = [
  // Disciplined parties: their voters rank their own list first.
  { id: "a", name: "حزب الف", code: "A", candidates: 12, minSeats: 0, voterShare: 0.18, loyalty: 0.9, slate: 0.8 },
  { id: "b", name: "حزب ب", code: "B", candidates: 10, minSeats: 0, voterShare: 0.15, loyalty: 0.9, slate: 0.8 },
  { id: "c", name: "حزب ج", code: "C", candidates: 6, minSeats: 0, voterShare: 0.08, loyalty: 0.9, slate: 0.9 },
  { id: "d", name: "حزب د", code: "D", candidates: 5, minSeats: 0, voterShare: 0.07, loyalty: 0.9, slate: 0.9 },
  // Looser tendencies: real affinity, weaker discipline.
  { id: "e", name: "جریان ه", code: "E", candidates: 9, minSeats: 0, voterShare: 0.12, loyalty: 0.5, slate: 0.3 },
  { id: "f", name: "جریان و", code: "F", candidates: 8, minSeats: 0, voterShare: 0.10, loyalty: 0.5, slate: 0.3 },
  // The unorganised remainder, four of whom are known by name.
  { id: "i", name: "مستقل‌ها", code: "I", candidates: 22, minSeats: 0, voterShare: 0.30, loyalty: 0, prominent: 4 },
];

/**
 * How each group's voters regard each other group, row = voters.
 * Asymmetric on purpose: ج and د will not rank الف, while الف's voters are
 * mildly willing to rank them; everyone is open to the independents.
 */
const AFF = [
  //        A     B     C     D     E     F     I
  /* A */ [ 1,  -0.2,  0.2,  0.2,  0.1,  0.1,  0.3],
  /* B */ [-0.2,  1,   0.1,  0.1,  0.2,  0.2,  0.3],
  /* C */ [-0.7, -0.1,  1,   0.5,  0.2,  0.1,  0.4],
  /* D */ [-0.7, -0.1,  0.5,  1,   0.2,  0.1,  0.4],
  /* E */ [ 0.1,  0.2,  0.1,  0.1,  1,    0.5,  0.4],
  /* F */ [ 0.1,  0.2,  0.1,  0.1,  0.5,  1,    0.4],
  /* I */ [ 0.1,  0.1,  0.1,  0.1,  0.2,  0.2,  0.3],
];

function scenario(depth: number, seed = 4105): SimConfig {
  return {
    voters: VOTERS,
    seats: SEATS,
    groups: GROUPS,
    affinity: AFF,
    blocLoyalty: 0.6,
    qualitySpread: 0.5,
    rankingDepth: depth,
    candidatesVote: true,
    seed,
  };
}

/** Observed in the real count, for comparison. */
const OBSERVED = {
  quota: 3.08,
  first: 49.5,
  topTwo: 69.1,
  topThree: 80.4,
  fourthPlus: 14.5,
  neverUsed: 4.0,
  differing: 12,
};

const pct = (x: number, n: number) => (n > 0 ? (x / n) * 100 : 0);
const f = (x: number, d = 1) => x.toFixed(d);

function run(depth: number, seed = 4105) {
  const e = generateElectorate(scenario(depth, seed));
  const result = stv(e.ballots, e.candidates, {
    nseats: SEATS,
    groups: e.groups,
    ties: "o",
    seed: 1234,
    invalidPartial: true,
  });
  const b = breadth(e.ballots, SEATS);
  const d = divergence(result.elected, b);
  const r = result.rankEffect;
  const at = (i: number) => pct(r.usedAtRank[i] ?? 0, r.total);
  const meanNamed = b.percent.reduce((sum, x) => sum + x, 0) / 100;
  return {
    depth,
    meanNamed,
    maxBreadth: Math.max(...b.percent),
    quota: result.quotaAtStart,
    first: at(0),
    topTwo: at(0) + at(1),
    topThree: at(0) + at(1) + at(2),
    fourthPlus: r.usedAtRank.slice(3).reduce((s, x) => s + x, 0) / r.total * 100,
    neverUsed: pct(r.neverUsed, r.total),
    differing: d.differing,
    d,
    e,
    result,
    picture: ballotPicture(e),
  };
}

console.log("گروه سیاسی — 114 voters, 72 candidates, 36 seats, candidates vote\n");
console.log("Assumed: 4 disciplined parties, 2 looser tendencies, 22 independents (4 well known),");
console.log("with an asymmetric regard matrix. None of that is in the published record.\n");

console.log("How the count behaves as the ballot gets deeper");
console.log("(names/ballot and max breadth use the commission's own measure, applied to these ballots)\n");
const head =
  `${"depth".padStart(6)}${"names/ballot".padStart(14)}${"max breadth".padStart(13)}` +
  `${"1st".padStart(8)}${"top 3".padStart(8)}${"4th+".padStart(8)}${"unused".padStart(9)}${"differ".padStart(11)}`;
console.log(head);
console.log("-".repeat(head.length));
for (const depth of [5, 10, 20, 25, 30, 36]) {
  const x = run(depth);
  console.log(
    `${String(depth).padStart(6)}${f(x.meanNamed).padStart(14)}${(f(x.maxBreadth) + "%").padStart(13)}` +
      `${(f(x.first) + "%").padStart(8)}${(f(x.topThree) + "%").padStart(8)}` +
      `${(f(x.fourthPlus) + "%").padStart(8)}${(f(x.neverUsed) + "%").padStart(9)}` +
      `${(String(x.differing) + "/36").padStart(11)}`
  );
}
console.log("-".repeat(head.length));
console.log(
  `${"real".padStart(6)}${("\u2265 21.4").padStart(14)}${("75.4%").padStart(13)}` +
    `${(f(OBSERVED.first) + "%").padStart(8)}${(f(OBSERVED.topThree) + "%").padStart(8)}` +
    `${(f(OBSERVED.fourthPlus) + "%").padStart(8)}${(f(OBSERVED.neverUsed) + "%").padStart(9)}` +
    `${(String(OBSERVED.differing) + "/36").padStart(11)}`
);

/* ------------------------------------------------------ the closest run --- */

const best = run(10);
console.log("\n\nAt depth 10, in detail\n");
const p = best.picture;
console.log(`Ballots that never leave their own group   ${f(p.insularPct)}%`);
console.log(`First preferences crossing a group line    ${f(p.crossoverPct)}%`);
console.log(`Candidates nobody ranked                   ${p.neverRanked}`);
console.log(`Opening quota                              ${f(best.quota, 2)} votes\n`);

console.log("Seats won, against each group's share of the electorate");
console.log(
  `${"group".padEnd(12)}${"cands".padStart(7)}${"voters".padStart(8)}` +
    `${"seats".padStart(7)}${"own 1st".padStart(9)}`
);
for (const g of best.picture.groups) {
  const spec = GROUPS.find((x) => x.name === g.name)!;
  const won = best.result.seatsByGroup[spec.id] ?? 0;
  console.log(
    `${g.name.padEnd(12)}${String(g.candidates).padStart(7)}${(f(g.votersPct, 0) + "%").padStart(8)}` +
      `${String(won).padStart(7)}${(f(g.ownFirstPct, 0) + "%").padStart(9)}`
  );
}

const d = best.d;
console.log(`\nAgainst plurality-at-large on the same ballots: ${d.differing} of 36 seats differ`);
if (d.transferableOnlyRange && d.pluralityOnlyRange) {
  console.log(
    `  elected by the transferable count alone — breadth ${f(d.transferableOnlyRange[0])}% – ${f(d.transferableOnlyRange[1])}%`
  );
  console.log(
    `  elected by plurality alone            — breadth ${f(d.pluralityOnlyRange[0])}% – ${f(d.pluralityOnlyRange[1])}%`
  );
}
console.log("  (the two ranges cannot overlap; plurality takes the top 36 by that very score)");

/* ------------------------------------------- what a smaller room does ----- */

const LOSERS = 72 - SEATS;
console.log(`
A ceiling that no configuration can beat

  ${LOSERS} of the 72 candidates were not elected. If each ranked themselves first,
  each holds their own ballot at weight 1 until they are eliminated, so
  ${LOSERS} units of voting power — ${f((LOSERS / VOTERS) * 100)}% of the electorate — were committed
  before counting began to being spent somewhere other than the voter's own
  first preference.

  ceiling on first-preference spending  ${f(((VOTERS - LOSERS) / VOTERS) * 100)}%
  observed                              ${f(OBSERVED.first)}%
  observed as a share of the ceiling    ${f((OBSERVED.first / ((VOTERS - LOSERS) / VOTERS) / 100) * 100)}%

  This does not depend on any assumption in this file. It follows from the
  seat count, the field size and the recommendation to rank oneself first.
`);

console.log("\nIf the same 114 voters elected fewer seats in one district\n");
console.log(`${"seats".padStart(6)}${"quota".padStart(8)}${"top 3".padStart(9)}${"4th+".padStart(8)}`);
for (const seats of [36, 18, 12, 6]) {
  const e = generateElectorate({ ...scenario(10), seats });
  const res = stv(e.ballots, e.candidates, {
    nseats: seats,
    ties: "o",
    seed: 1234,
    invalidPartial: true,
  });
  const r = res.rankEffect;
  const top3 = (r.usedAtRank[0] + r.usedAtRank[1] + r.usedAtRank[2]) / r.total * 100;
  const rest = r.usedAtRank.slice(3).reduce((s, x) => s + x, 0) / r.total * 100;
  console.log(
    `${String(seats).padStart(6)}${f(res.quotaAtStart, 2).padStart(8)}` +
      `${(f(top3) + "%").padStart(9)}${(f(rest) + "%").padStart(8)}`
  );
}
