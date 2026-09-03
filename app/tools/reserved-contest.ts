/**
 * Who takes a reserved seat: the broad candidate, or the concentrated one?
 *
 * A floor guarantees a category k seats. It does not say *which* k of the
 * category's candidates get them — the count decides that by its own rule.
 * The claim under test is that someone ranked on 61% of ballots would probably
 * be among the k, because breadth is what the floor is meant to reward.
 *
 * The room is the real election's shape: 114 voters, 72 candidates, 36 seats,
 * quota 3.08, ballots ~22 names deep, and a field organised into disciplined
 * blocs — which is what makes a seat hard to win at that quota. Into it are
 * spliced six candidates of one identity category, differing only in where on
 * the ballot they appear. Presence and position are separate dials, and that
 * separation is the whole point: "on 61% of ballots" says nothing about
 * position, and position is what an STV count actually reads.
 */
import { generateElectorate } from "../src/sim/generate";
import type { GroupSpec, SimConfig } from "../src/sim/generate";
import { Rng } from "../src/stv/rng";
import { stv } from "../src/stv/stv";
import type { Ballots, Group } from "../src/stv/types";

const VOTERS = 114;
const SEATS = 36;
const DEPTH = 22;
const EPS = 0.001;

/** The 66-candidate field: disciplined parties, looser tendencies, independents. */
const FIELD_GROUPS: GroupSpec[] = [
  { id: "a", name: "A", code: "A", candidates: 12, minSeats: 0, voterShare: 0.20, loyalty: 0.9, slate: 0.85 },
  { id: "b", name: "B", code: "B", candidates: 11, minSeats: 0, voterShare: 0.18, loyalty: 0.9, slate: 0.85 },
  { id: "c", name: "C", code: "C", candidates: 9,  minSeats: 0, voterShare: 0.14, loyalty: 0.9, slate: 0.85 },
  { id: "d", name: "D", code: "D", candidates: 8,  minSeats: 0, voterShare: 0.12, loyalty: 0.9, slate: 0.85 },
  { id: "e", name: "E", code: "E", candidates: 9,  minSeats: 0, voterShare: 0.14, loyalty: 0.5, slate: 0.3 },
  { id: "f", name: "F", code: "F", candidates: 8,  minSeats: 0, voterShare: 0.12, loyalty: 0.5, slate: 0.3 },
  { id: "i", name: "I", code: "I", candidates: 9,  minSeats: 0, voterShare: 0.10, loyalty: 0,   prominent: 2 },
];
const FIELD = FIELD_GROUPS.reduce((s, g) => s + g.candidates, 0);

/** A category candidate: how often they are ranked, and how early. */
interface Profile {
  label: string;
  presence: number;
  lo: number;
  hi: number;
}

function fieldConfig(seed: number): SimConfig {
  return {
    voters: VOTERS,
    seats: SEATS,
    groups: FIELD_GROUPS,
    blocLoyalty: 0.6,
    qualitySpread: 0.5,
    // Generated deeper than DEPTH so that splicing in the category pushes
    // names off the end rather than running out of ballot.
    rankingDepth: DEPTH + 8,
    candidatesVote: true,
    seed,
  };
}

function buildBallots(profiles: Profile[], seed: number): Ballots {
  const { ballots: fieldBallots } = generateElectorate(fieldConfig(seed));
  const rng = new Rng(seed ^ 0x5eed);
  const M = FIELD + profiles.length;
  const out: Ballots = [];

  for (const row of fieldBallots) {
    // Recover this voter's field ranking as an ordered list.
    const order = row
      .map((rank, j) => ({ j, rank }))
      .filter((x) => x.rank > 0)
      .sort((a, b) => a.rank - b.rank)
      .map((x) => x.j);

    // Splice each category candidate in at their characteristic depth.
    // Deepest first, so an earlier insertion does not displace a later one.
    profiles
      .map((p, i) => ({ p, i }))
      .sort((x, y) => y.p.lo - x.p.lo)
      .forEach(({ p, i }) => {
        if (rng.next() >= p.presence) return;
        const span = p.hi - p.lo + 1;
        const pos = Math.min(order.length, p.lo - 1 + Math.floor(rng.next() * span));
        order.splice(pos, 0, FIELD + i);
      });

    const ballot = new Array<number>(M).fill(0);
    order.slice(0, DEPTH).forEach((c, k) => (ballot[c] = k + 1));
    out.push(ballot);
  }
  return out;
}

function run(profiles: Profile[], floor: number, seed: number): Set<number> {
  const M = FIELD + profiles.length;
  const names = Array.from({ length: M }, (_, j) =>
    j < FIELD ? `F${j}` : profiles[j - FIELD].label
  );
  const groups: Group[] =
    floor > 0
      ? [{ id: "min", name: "category", members: profiles.map((_, i) => FIELD + i), minSeats: floor }]
      : [];
  const r = stv(buildBallots(profiles, seed), names, {
    nseats: SEATS,
    groups,
    eps: EPS,
    seed: 7,
  });
  return new Set(r.elected);
}

const SEEDS = 150;

function trial(profiles: Profile[], floor: number) {
  const wins = profiles.map(() => 0);
  const breadthSum = profiles.map(() => 0);
  for (let s = 0; s < SEEDS; s++) {
    const seed = 1000 + s;
    const b = buildBallots(profiles, seed);
    profiles.forEach((_, i) => {
      breadthSum[i] += b.reduce((t, row) => t + (row[FIELD + i] > 0 ? 1 : 0), 0) / VOTERS;
    });
    const elected = run(profiles, floor, seed);
    profiles.forEach((_, i) => {
      if (elected.has(FIELD + i)) wins[i]++;
    });
  }
  return {
    p: wins.map((w) => w / SEEDS),
    breadth: breadthSum.map((v) => v / SEEDS),
  };
}

// Three broad-but-late candidates — the people the claim is about — against
// three narrow-but-early ones of the same declared identity.
const PROFILES: Profile[] = [
  { label: "BROAD-80", presence: 0.94, lo: 10, hi: 20 },
  { label: "BROAD-61", presence: 0.72, lo: 10, hi: 20 },
  { label: "BROAD-54", presence: 0.64, lo: 10, hi: 20 },
  { label: "NARROW-a", presence: 0.20, lo: 1, hi: 4 },
  { label: "NARROW-b", presence: 0.20, lo: 1, hi: 4 },
  { label: "NARROW-c", presence: 0.20, lo: 1, hi: 4 },
];

console.log(`${VOTERS} voters, ${FIELD + PROFILES.length} candidates, ${SEATS} seats, quota ${(VOTERS / (SEATS + 1) + EPS).toFixed(2)}`);
console.log(`category of ${PROFILES.length}, floor 3, ${SEEDS} elections each\n`);
const a = trial(PROFILES, 0);
const b = trial(PROFILES, 3);
console.log("candidate     ranked on   ballot rank   P(elected) no floor   floor=3");
console.log("-".repeat(76));
PROFILES.forEach((p, i) => {
  console.log(
    `${p.label.padEnd(12)} ${(a.breadth[i] * 100).toFixed(0).padStart(7)}%   ` +
      `${`${p.lo}-${p.hi}`.padStart(11)}   ` +
      `${(a.p[i] * 100).toFixed(0).padStart(15)}%   ` +
      `${(b.p[i] * 100).toFixed(0).padStart(7)}%`
  );
});
const broadSeats = b.p.slice(0, 3).reduce((s, v) => s + v, 0);
console.log(`\nof the 3 reserved seats, ${broadSeats.toFixed(2)} go to broad candidates on average.`);

// ---------------------------------------------------------------------------
// How high must the floor be before it reaches the broad candidates?
// ---------------------------------------------------------------------------
console.log("\nfloor   " + PROFILES.map((p) => p.label.padStart(9)).join("") + "   broad seats");
console.log("-".repeat(76));
for (let f = 0; f <= 6; f++) {
  const t = trial(PROFILES, f);
  const broad = t.p.slice(0, 3).reduce((s, v) => s + v, 0);
  console.log(
    `${String(f).padStart(5)}   ` +
      t.p.map((v) => `${(v * 100).toFixed(0)}%`.padStart(9)).join("") +
      `   ${broad.toFixed(2)}`
  );
}

// ---------------------------------------------------------------------------
// Sensitivity: is the result only true because the narrow rivals were strong
// enough to win unaided? Weaken them below the quota and re-run the sweep.
// ---------------------------------------------------------------------------
const WEAK: Profile[] = [
  { label: "BROAD-80", presence: 0.94, lo: 10, hi: 20 },
  { label: "BROAD-61", presence: 0.72, lo: 10, hi: 20 },
  { label: "BROAD-54", presence: 0.64, lo: 10, hi: 20 },
  { label: "narrow-a", presence: 0.05, lo: 1, hi: 4 },
  { label: "narrow-b", presence: 0.05, lo: 1, hi: 4 },
  { label: "narrow-c", presence: 0.05, lo: 1, hi: 4 },
];
console.log("\nnarrow rivals weakened to ~5% of ballots (below quota unaided)");
console.log("floor   " + WEAK.map((p) => p.label.padStart(9)).join("") + "   broad seats");
console.log("-".repeat(76));
for (let f = 0; f <= 4; f++) {
  const t = trial(WEAK, f);
  const broad = t.p.slice(0, 3).reduce((s, v) => s + v, 0);
  console.log(
    `${String(f).padStart(5)}   ` +
      t.p.map((v) => `${(v * 100).toFixed(0)}%`.padStart(9)).join("") +
      `   ${broad.toFixed(2)}`
  );
}
