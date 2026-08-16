/**
 * The experiments reported in docs/exp.md.
 *
 *   npx vite-node tools/experiments.ts
 *
 * Every number in that document comes from this file. It is deterministic:
 * the ballot seed and the tie-break seed are both fixed, so re-running it
 * reproduces the report exactly.
 *
 * A. Forwards-then-ordered ("f") versus ordered-only ("o").
 * B. Do the random draws touch the result at all?
 * C. Bloc loyalty.
 *
 * Each is run at two ranking depths, because how many candidates a voter is
 * willing to rank turns out to drive almost everything else.
 */
import { generateElectorate } from "../src/sim/generate";
import type { GroupSpec, SimConfig } from "../src/sim/generate";
import { stv } from "../src/stv/stv";

const GROUPS: GroupSpec[] = [
  { id: "w", name: "Women", code: "W", candidates: 30, minSeats: 4, voterShare: 0.5 },
  { id: "m", name: "Men", code: "M", candidates: 30, minSeats: 0, voterShare: 0.4 },
  { id: "b", name: "Minority bloc", code: "B", candidates: 12, minSeats: 2, voterShare: 0.1 },
];

const SEATS = 12;
const TIE_SEED = 1234;
const DEPTHS = [10, 36];

function base(seed: number, blocLoyalty: number, rankingDepth: number): SimConfig {
  return {
    voters: 100,
    seats: SEATS,
    groups: GROUPS,
    blocLoyalty,
    qualitySpread: 0.5,
    rankingDepth,
    seed,
  };
}

function run(cfg: SimConfig, ties: "f" | "o", tieSeed = TIE_SEED) {
  const elect = generateElectorate(cfg);
  const result = stv(elect.ballots, elect.candidates, {
    nseats: cfg.seats,
    ties,
    groups: elect.groups,
    seed: tieSeed,
  }) as any;
  const names: string[] = result.elected.map((i: number) => elect.candidates[i]);
  return { names, result, elect };
}

const notIn = (a: string[], b: string[]) => {
  const A = new Set(a);
  return b.filter((x) => !A.has(x)).length;
};

const row = (cells: (string | number)[], w = 13) =>
  cells.map((c, i) => String(c).padEnd(i === 0 ? 8 : w)).join("");

// ------------------------------------------------------------------ preamble
console.log("candidates: 72   seats: 12   voters: 100   ballot seeds: 1..100");
console.log("groups: Women 30 (floor 4) | Men 30 (floor 0) | Minority bloc 12 (floor 2)");

// ---------------------------------------------------------------------------
// How much of the field does a voter actually touch?
// ---------------------------------------------------------------------------
console.log("\n" + "=".repeat(74));
console.log("0. COVERAGE: how many candidates nobody ranks");
console.log("=".repeat(74));
console.log(row(["depth", "slots", "never ranked", "of 72"]));
for (const depth of DEPTHS) {
  let unranked = 0;
  for (let s = 1; s <= 40; s++) {
    const e = generateElectorate(base(s, 0.6, depth));
    const seen = new Set<number>();
    e.ballots.forEach((b) => b.forEach((r, i) => { if (r >= 1) seen.add(i); }));
    unranked += e.candidates.length - seen.size;
  }
  console.log(row([depth, 100 * depth, (unranked / 40).toFixed(1), 72]));
}

// ---------------------------------------------------------------------------
// A. forwards-then-ordered vs ordered-only
// ---------------------------------------------------------------------------
console.log("\n" + "=".repeat(74));
console.log("A. forwards-then-ordered ('f')  vs  ordered-only ('o')   100 elections");
console.log("=".repeat(74));
console.log(row(["depth", "same set", "same order", "ties", "by forwards", "to ordered"]));

for (const depth of DEPTHS) {
  let sameSet = 0, sameOrder = 0, ties = 0, byForwards = 0;
  const changed: number[] = [];
  for (let s = 1; s <= 100; s++) {
    const cfg = base(s, 0.6, depth);
    const f = run(cfg, "f");
    const o = run(cfg, "o");
    const d = notIn(f.names, o.names);
    if (d === 0) { sameSet++; if (f.names.join() === o.names.join()) sameOrder++; }
    else changed.push(d);
    ties += f.result.ties.length;
    byForwards += f.result.ties.filter((t: any) => t.resolution === "f").length;
  }
  console.log(row([depth, `${sameSet}/100`, `${sameOrder}/100`, ties, byForwards, ties - byForwards]));
  if (changed.length)
    console.log(
      `         when they differ: ${changed.length} elections, ` +
      `mean ${(changed.reduce((a, b) => a + b, 0) / changed.length).toFixed(2)} of ${SEATS} seats, ` +
      `max ${Math.max(...changed)}`
    );
}

// ---------------------------------------------------------------------------
// B. do the draws matter?
// ---------------------------------------------------------------------------
console.log("\n" + "=".repeat(74));
console.log("B. RANDOM DRAWS: do they touch the result?   40 elections, ties = 'o'");
console.log("=".repeat(74));
console.log(row(["depth", "ties", "draws", "decided", "all at 0", "seed swaps"], 12));
console.log(row(["", "", "", "election", "votes", "that moved"], 12));

for (const depth of DEPTHS) {
  let ties = 0, draws = 0, inElection = 0, atZero = 0, moved = 0, comparisons = 0;
  for (let s = 1; s <= 40; s++) {
    const cfg = base(s, 0.6, depth);
    const b = run(cfg, "o");
    ties += b.result.ties.length;
    const drawn = b.result.ties.filter((t: any) => t.resolution.endsWith("s"));
    draws += drawn.length;
    for (const t of drawn) {
      if (t.purpose === "election") inElection++;
      const votes = b.result.counts[t.count - 1].votes;
      if (t.tied.every((c: number) => votes[c] === 0)) atZero++;
    }
    const ref = [...b.names].sort().join(",");
    for (const alt of [7, 99, 2026]) {
      comparisons++;
      const w = [...run(cfg, "o", alt).names].sort().join(",");
      if (w !== ref) moved++;
    }
  }
  console.log(row([depth, ties, draws, inElection, atZero, `${moved}/${comparisons}`], 12));
}

// ---------------------------------------------------------------------------
// C. bloc loyalty
// ---------------------------------------------------------------------------
console.log("\n" + "=".repeat(74));
console.log("C. BLOC LOYALTY   40 elections per level, ties = 'o'");
console.log("=".repeat(74));

for (const depth of DEPTHS) {
  console.log(`\n-- ranking depth ${depth} --`);
  console.log(row(["loyalty", "women", "men", "bloc", "floors bound", "drift vs 0"]));
  const ref: string[][] = [];
  for (const loyalty of [0.0, 0.2, 0.4, 0.6, 0.8, 1.0]) {
    const seats = [0, 0, 0];
    let bound = 0, drift = 0;
    for (let s = 1; s <= 40; s++) {
      const { names, result, elect } = run(base(s, loyalty, depth), "o");
      names.forEach((n) => seats[elect.candidateGroup[elect.candidates.indexOf(n)]]++);
      bound += result.constraints.length;
      if (loyalty === 0) ref[s] = names; else drift += notIn(ref[s], names);
    }
    console.log(row([
      loyalty.toFixed(1),
      (seats[0] / 40).toFixed(2),
      (seats[1] / 40).toFixed(2),
      (seats[2] / 40).toFixed(2),
      (bound / 40).toFixed(2),
      loyalty === 0 ? "-" : (drift / 40).toFixed(2),
    ]));
  }
}
console.log("\nseat columns are mean seats won per election, out of 12.");

// ---------------------------------------------------------------------------
// D. What does each group win WITHOUT a floor?
//
// This is the experiment the recommendation rests on: the floors only tell you
// what a group is guaranteed, not what it would have earned unaided. Running
// the same ballots with every floor set to zero separates the two.
// ---------------------------------------------------------------------------
console.log("\n" + "=".repeat(74));
console.log("D. UNAIDED PERFORMANCE   100 elections per level, no floors, depth 36");
console.log("=".repeat(74));

const NO_FLOORS: GroupSpec[] = GROUPS.map((g) => ({ ...g, minSeats: 0 }));
const RUNS = 100;

function unaided(loyalty: number) {
  const per = [[], [], []] as number[][];
  for (let s = 1; s <= RUNS; s++) {
    const cfg: SimConfig = { ...base(s, loyalty, 36), groups: NO_FLOORS };
    const elect = generateElectorate(cfg);
    const r = stv(elect.ballots, elect.candidates, {
      nseats: SEATS, ties: "o", groups: elect.groups, seed: TIE_SEED,
    }) as any;
    const seats = [0, 0, 0];
    r.elected.forEach((i: number) => seats[elect.candidateGroup[i]]++);
    seats.forEach((v, g) => per[g].push(v));
  }
  return per;
}

const pct = (xs: number[], f: (x: number) => boolean) =>
  ((100 * xs.filter(f).length) / xs.length).toFixed(0) + "%";
const mean = (xs: number[]) => (xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(2);

for (const [gi, label, floor] of [[2, "MINORITY BLOC (12 cand, 10% of voters, floor 2)", 2],
                                  [0, "WOMEN (30 cand, 50% of voters, floor 4)", 4]] as const) {
  console.log(`\n-- ${label} --`);
  console.log(row(["loyalty", "mean", "min", "max", "won 0", `below ${floor}`, "floor needed"], 12));
  for (const loyalty of [0.0, 0.2, 0.4, 0.6, 0.8, 1.0]) {
    const xs = unaided(loyalty)[gi];
    console.log(row([
      loyalty.toFixed(1), mean(xs), Math.min(...xs), Math.max(...xs),
      pct(xs, (x) => x === 0), pct(xs, (x) => x < floor),
      xs.filter((x) => x < floor).length ? "yes" : "no",
    ], 12));
  }
}
