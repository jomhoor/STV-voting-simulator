/**
 * A body of 114 with four disciplined caucuses of five, a women's caucus of
 * thirteen, four small minorities of two or three, ten independents and an
 * unorganised remainder — filling 36 seats by STV with no floors.
 *
 * Three questions, in the order they matter:
 *   1. What does the quota alone guarantee each bloc, before any campaigning?
 *   2. What does a circulated 36-name list actually buy the people who follow it?
 *   3. Who pays for it — the independents, or the two-person minorities?
 * The list is modelled the way a list really works: a set of voters rank the
 * same 36 names in the same order at the top of their ballot, then fall back on
 * their own preferences. Nothing forces them to; nothing stops them either.
 */
import { generateElectorate } from "../src/sim/generate";
import type { GroupSpec, SimConfig } from "../src/sim/generate";
import { stv } from "../src/stv/stv";
import type { Ballots } from "../src/stv/types";

const VOTERS = 114, SEATS = 36;

// candidates, voters behind them, loyalty. The independents and the remainder
// carry no loyalty at all: that is what makes them independent.
const SPEC: [string, string, number, number, number][] = [
  ["p1", "Caucus 1", 5, 8, 0.9],
  ["p2", "Caucus 2", 5, 8, 0.9],
  ["p3", "Caucus 3", 5, 8, 0.9],
  ["p4", "Caucus 4", 5, 8, 0.9],
  ["w", "Women's caucus", 13, 24, 0.9],
  ["m1", "Minority A (3)", 3, 5, 0.9],
  ["m2", "Minority B (3)", 3, 5, 0.9],
  ["m3", "Minority C (2)", 2, 4, 0.9],
  ["m4", "Minority D (2)", 2, 4, 0.9],
  ["ind", "Independents", 10, 20, 0.0],
  ["rest", "Unorganised", 20, 20, 0.0],
];
const groups: GroupSpec[] = SPEC.map(([id, name, c, v, loy]) => ({
  id, name, code: id.toUpperCase() + "_", candidates: c, minSeats: 0,
  voterShare: v / VOTERS, loyalty: loy, slate: loy > 0 ? 0.8 : 0, prominent: 1,
}));
const CANDS = SPEC.reduce((s, r) => s + r[2], 0);

const cfg = (seed: number): SimConfig => ({
  voters: VOTERS, seats: SEATS, groups, blocLoyalty: 0.3,
  qualitySpread: 0.5, rankingDepth: CANDS, candidatesVote: true, seed,
});

const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);
const count = (b: Ballots, e: any) =>
  stv(b, e.candidates, { nseats: SEATS, ties: "f", groups: e.groups, seed: 1234 }) as any;

/** Block vote for comparison: every voter's top 36 marks count equally. */
function blockVote(b: Ballots): number[] {
  const tally = new Array(CANDS).fill(0);
  for (const row of b) row.forEach((r, j) => { if (r >= 1 && r <= SEATS) tally[j]++; });
  return tally.map((v, j) => [v, j] as const).sort((a, b2) => b2[0] - a[0] || a[1] - b2[1])
    .slice(0, SEATS).map(([, j]) => j);
}

const byGroup = (e: any, won: number[]) => {
  const s = Object.fromEntries(SPEC.map(([id]) => [id, 0]));
  for (const c of won) s[SPEC[e.candidateGroup[c]][0]]++;
  return s;
};
const acc = () => Object.fromEntries(SPEC.map(([id]) => [id, 0])) as Record<string, number>;
const add = (a: Record<string, number>, b: Record<string, number>) => { for (const k in b) a[k] += b[k]; };
const show = (label: string, a: Record<string, number>, n: number) =>
  console.log(label.padEnd(22) + SPEC.map(([id]) => (a[id] / n).toFixed(1).padStart(6)).join(""));
const HEAD = " ".repeat(22) + SPEC.map(([id]) => id.padStart(6)).join("");

console.log(`${VOTERS} voters, ${CANDS} candidates, ${SEATS} seats, candidates vote, no reserved seats.`);
{
  const e = generateElectorate(cfg(1));
  console.log(`Droop quota: ${count(e.ballots, e).quotaAtStart.toFixed(2)} votes.\n`);
}
console.log("What the quota alone entitles each bloc to, if perfectly disciplined:");
for (const [, name, c, v] of SPEC) {
  if (v === 0) continue;
  console.log(`  ${name.padEnd(18)} ${String(v).padStart(3)} voters / 3.08 = ${(v / 3.082).toFixed(1).padStart(4)} quotas  ->  ${Math.floor(v / 3.082)} seats floor (has ${c} candidates)`);
}

console.log("\nA. No list. Seats won, averaged over 20 elections.");
console.log(HEAD);
{
  const stvS = acc(), blkS = acc();
  for (const s of SEEDS) {
    const e = generateElectorate(cfg(s));
    add(stvS, byGroup(e, count(e.ballots, e).elected));
    add(blkS, byGroup(e, blockVote(e.ballots)));
  }
  show("  STV", stvS, SEEDS.length);
  show("  block vote", blkS, SEEDS.length);
}

/**
 * The list: the four caucuses and the women's caucus agree a joint slate of 36,
 * which is all 33 of their own people plus three of the unorganised. `followers`
 * voters, drawn from those caucuses first and then from the unorganised, write
 * it down in order before writing anything of their own.
 */
function applyList(e: any, ballots: Ballots, followers: number): Ballots {
  const coalition = ["p1", "p2", "p3", "p4", "w"];
  const listed = e.candidates.map((_: string, j: number) => j)
    .filter((j: number) => coalition.includes(SPEC[e.candidateGroup[j]][0]));
  for (let j = 0; listed.length < SEATS; j++) {
    if (SPEC[e.candidateGroup[j]][0] === "rest") listed.push(j);
  }
  // Who follows it: the coalition's own voters first, then whoever else joins.
  const pool = ballots.map((_, i) => i)
    .sort((a, b) => Number(!coalition.includes(SPEC[e.voterGroup[b]][0])) -
                    Number(!coalition.includes(SPEC[e.voterGroup[a]][0])) || a - b)
    .slice(0, followers);
  const follows = new Set(pool);
  return ballots.map((row, i) => {
    if (!follows.has(i)) return row;
    const out = new Array(CANDS).fill(0);
    listed.forEach((j: number, k: number) => (out[j] = k + 1));
    // Behind the list, their own ranking of everyone the list left out.
    row.map((r, j) => [r, j] as const)
      .filter(([r, j]) => r > 0 && out[j] === 0)
      .sort((a, b) => a[0] - b[0])
      .forEach(([, j], k) => (out[j] = SEATS + k + 1));
    return out;
  });
}

console.log("\nB. A 36-name coalition list, by how many of the 114 follow it.");
console.log("   seats the list's own 36 names take, STV vs block vote:");
console.log("followers  quotas bought   STV seats to list   block-vote seats to list");
for (const f of [0, 15, 25, 35, 45, 57, 70]) {
  let stvL = 0, blkL = 0;
  for (const s of SEEDS) {
    const e = generateElectorate(cfg(s));
    const b = applyList(e, e.ballots, f);
    const coalition = ["p1", "p2", "p3", "p4", "w"];
    const L = new Set<number>(e.candidates.map((_: string, j: number) => j)
      .filter((j: number) => coalition.includes(SPEC[e.candidateGroup[j]][0])));
    for (let j = 0; L.size < SEATS; j++) if (SPEC[e.candidateGroup[j]][0] === "rest") L.add(j);
    stvL += count(b, e).elected.filter((c: number) => L.has(c)).length;
    blkL += blockVote(b).filter((c) => L.has(c)).length;
  }
  console.log(`${String(f).padStart(9)}  ${(f / 3.082).toFixed(1).padStart(13)}  ${(stvL / SEEDS.length).toFixed(1).padStart(18)}  ${(blkL / SEEDS.length).toFixed(1).padStart(24)}`);
}

console.log("\nC. Who pays for the list? Seats by group at each level of following (STV).");
console.log(HEAD);
for (const f of [0, 25, 45, 57]) {
  const g = acc();
  for (const s of SEEDS) {
    const e = generateElectorate(cfg(s));
    add(g, byGroup(e, count(applyList(e, e.ballots, f), e).elected));
  }
  show(`  ${f} followers`, g, SEEDS.length);
}

console.log("\nD. Same, under block vote instead of STV.");
console.log(HEAD);
for (const f of [0, 45, 57]) {
  const g = acc();
  for (const s of SEEDS) {
    const e = generateElectorate(cfg(s));
    add(g, byGroup(e, blockVote(applyList(e, e.ballots, f))));
  }
  show(`  ${f} followers`, g, SEEDS.length);
}
