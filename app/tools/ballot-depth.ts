/**
 * How deep does a 114-voter, 73-candidate, 36-seat STV count actually reach into
 * a ballot, and how much of the result rests on preferences the voter is
 * unlikely to have meant?
 *
 * Two questions, kept apart:
 *   1. Depth *asked for* vs depth *spent* — rankEffect answers this directly.
 *   2. Whether the tail is load-bearing — keep the first k preferences and
 *      randomise everything behind them; count how many of the 36 seats move.
 * The second is the one that matters. A tail that is never reached costs the
 * voter effort; a tail that is reached but arbitrary costs the assembly seats.
 */
import { generateElectorate } from "../src/sim/generate";
import type { SimConfig } from "../src/sim/generate";
import { stv } from "../src/stv/stv";
import { Rng } from "../src/stv/rng";
import type { Ballots } from "../src/stv/types";

const VOTERS = 114, CANDS = 73, SEATS = 36;

// Five groups, sized as the real field was, with no reserved seats: the
// question is about ballot depth, not about floors.
const sizes = [10, 14, 12, 20, 17];
const cfg = (seed: number, depth: number): SimConfig => ({
  voters: VOTERS,
  seats: SEATS,
  groups: sizes.map((n, i) => ({
    id: `g${i}`, name: `G${i}`, code: `G${i}_`,
    candidates: n, minSeats: 0, voterShare: 1 / sizes.length,
    loyalty: 0.45, prominent: 2, slate: 0.2,
  })),
  blocLoyalty: 0.45,
  qualitySpread: 0.5,
  rankingDepth: depth,
  candidatesVote: true,
  seed,
});

const run = (b: Ballots, names: string[], groups: any[]) =>
  stv(b, names, { nseats: SEATS, ties: "f", groups, seed: 1234 });

const setOf = (r: any) => new Set<number>(r.elected);
const overlap = (a: Set<number>, b: Set<number>) => [...a].filter((x) => b.has(x)).length;

/** Keep preferences 1..k as cast; shuffle the ranks behind them. */
function scrambleTail(ballots: Ballots, k: number, rng: Rng): Ballots {
  return ballots.map((row) => {
    const tail = row.map((r, j) => [r, j] as const).filter(([r]) => r > k);
    const ranks = tail.map(([r]) => r);
    for (let i = ranks.length - 1; i > 0; i--) {
      const j = Math.floor(rng.next() * (i + 1));
      [ranks[i], ranks[j]] = [ranks[j], ranks[i]];
    }
    const out = row.slice();
    tail.forEach(([, j], i) => (out[j] = ranks[i]));
    return out;
  });
}

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const DEPTHS = [3, 5, 8, 12, 18, 24, 36, 50, 73];

console.log(`${VOTERS} voters, ${CANDS} candidates, ${SEATS} seats, candidates vote.`);
{
  const e = generateElectorate(cfg(1, 73));
  const r: any = run(e.ballots, e.candidates, e.groups);
  console.log(`Droop quota at the first count: ${r.quotaAtStart.toFixed(3)} votes ` +
    `(${(100 / VOTERS * r.quotaAtStart).toFixed(1)}% of the electorate)\n`);
}

console.log("A. Depth asked for vs depth the count actually spends");
console.log("depth  counts  seatsFilled  medianRankUsed  p90RankUsed  weightNeverUsed");
for (const d of DEPTHS) {
  let counts = 0, seats = 0, med = 0, p90 = 0, never = 0;
  for (const s of SEEDS) {
    const e = generateElectorate(cfg(s, d));
    const r: any = run(e.ballots, e.candidates, e.groups);
    counts += r.counts.length; seats += r.elected.length; never += r.rankEffect.neverUsed / r.rankEffect.total;
    const u = r.rankEffect.usedAtRank, tot = u.reduce((a: number, b: number) => a + b, 0);
    const at = (q: number) => { let c = 0; for (let i = 0; i < u.length; i++) { c += u[i]; if (c >= q * tot) return i + 1; } return u.length; };
    med += at(0.5); p90 += at(0.9);
  }
  const n = SEEDS.length;
  console.log(`${String(d).padStart(5)}  ${(counts / n).toFixed(1).padStart(6)}  ${(seats / n).toFixed(1).padStart(11)}  ` +
    `${(med / n).toFixed(1).padStart(14)}  ${(p90 / n).toFixed(1).padStart(11)}  ${(100 * never / n).toFixed(1).padStart(14)}%`);
}

console.log("\nB. Is the tail load-bearing? Keep prefs 1..k honest, randomise the rest.");
console.log("   (ballots ask for all 73; 10 seeds x 5 scrambles each)");
console.log("    k  seats unchanged of 36   seats moved");
for (const k of [1, 3, 5, 8, 12, 18, 24, 36]) {
  let same = 0, trials = 0;
  for (const s of SEEDS) {
    const e = generateElectorate(cfg(s, 73));
    const base = setOf(run(e.ballots, e.candidates, e.groups));
    for (let t = 0; t < 5; t++) {
      const rng = new Rng(9000 + 31 * s + t);
      const alt = setOf(run(scrambleTail(e.ballots, k, rng), e.candidates, e.groups));
      same += overlap(base, alt); trials++;
    }
  }
  const kept = same / trials;
  console.log(`${String(k).padStart(5)}  ${kept.toFixed(1).padStart(20)}   ${(SEATS - kept).toFixed(1).padStart(11)}`);
}

console.log("\nC. Truncation instead: ask for only d preferences, compare with the full ballot.");
console.log("depth  seats agreeing with depth-73 result");
{
  const full = SEEDS.map((s) => { const e = generateElectorate(cfg(s, 73)); return setOf(run(e.ballots, e.candidates, e.groups)); });
  for (const d of DEPTHS) {
    let same = 0;
    SEEDS.forEach((s, i) => {
      const e = generateElectorate(cfg(s, 73));
      const trunc = e.ballots.map((row) => row.map((r) => (r > d ? 0 : r)));
      same += overlap(full[i], setOf(run(trunc, e.candidates, e.groups)));
    });
    console.log(`${String(d).padStart(5)}  ${(same / SEEDS.length).toFixed(1).padStart(30)} / 36`);
  }
}

/**
 * D. The scramble in B assumes the tail is *noise*. If it is instead *biased* —
 * voters who run out of knowledge fall back on the order the names are printed
 * in — the tail stops cancelling out and starts electing people. Same setup,
 * but the tail beyond k is filled in ballot order rather than shuffled.
 */
console.log("\nD. Tail beyond k filled in ballot order (donkey vote) instead of at random");
console.log("    k  seats moved   of which won by the top third of the printed list");
for (const k of [1, 3, 5, 8, 12, 18]) {
  let moved = 0, top = 0;
  for (const s of SEEDS) {
    const e = generateElectorate(cfg(s, 73));
    const base = setOf(run(e.ballots, e.candidates, e.groups));
    const donkey = e.ballots.map((row) => {
      const tail = row.map((r, j) => [r, j] as const).filter(([r]) => r > k)
        .sort((a, b) => a[1] - b[1]);
      const ranks = tail.map(([r]) => r).sort((a, b) => a - b);
      const out = row.slice();
      tail.forEach(([, j], i) => (out[j] = ranks[i]));
      return out;
    });
    const alt = setOf(run(donkey, e.candidates, e.groups));
    moved += SEATS - overlap(base, alt);
    top += [...alt].filter((c) => !base.has(c) && c < CANDS / 3).length;
  }
  console.log(`${String(k).padStart(5)}  ${(moved / SEEDS.length).toFixed(1).padStart(11)}   ${(top / SEEDS.length).toFixed(1).padStart(45)}`);
}
