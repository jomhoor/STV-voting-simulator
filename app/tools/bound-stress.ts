/**
 * Is the aggregate cohesion bound actually sound?
 *
 * The bound proposed was  (F − c) / (m − c), where F is the first preferences
 * the group's candidates received, c its candidate count and m its membership.
 * Subtracting c assumes EVERY candidate ranked themselves first. If some did
 * not, the subtraction is too large, the bound comes out too low, and a
 * perfectly cohesive group can be certified "group-less" — a false positive in
 * the one direction that would seat somebody who should not be seated.
 *
 * Three versions are compared:
 *   naive   (F − c) / (m − c)          assumes every candidate self-voted
 *   safe     F / m                      assumes nothing whatsoever
 *   exact   (F − s) / (m − c)          uses s, the counted self-votes
 * against the truth, at several rates of compliance with the self-vote advice.
 */
import { generateElectorate } from "../src/sim/generate";
import type { GroupSpec, SimConfig } from "../src/sim/generate";
import { Rng } from "../src/stv/rng";

const VOTERS = 114, SEATS = 36, QUOTA = VOTERS / (SEATS + 1);
const BASE: [string, string, number, number, string][] = [
  ["p1", "حزب ۱", 5, 10, "bloc"], ["w", "بلوک زنان", 13, 24, "bloc"],
  ["gA", "بی‌تشکل ۸ نفره", 4, 8, "latent"],
  ["gB", "بی‌تشکل ۶ نفره", 3, 6, "latent"],
  ["ind", "مستقل‌ها", 10, 18, "free"], ["rest", "بی‌تشکل عمومی", 39, 48, "free"],
];
const CANDS = BASE.reduce((s, r) => s + r[2], 0);
const G = BASE.length, kind = (i: number) => BASE[i][4];
const affinity = Array.from({ length: G }, (_, g) => Array.from({ length: G }, (_, h) =>
  g === h ? 1 : (kind(g) === "bloc" && kind(h) === "bloc" ? -0.6 : 0)));
const cfg = (seed: number): SimConfig => ({
  voters: VOTERS, seats: SEATS,
  groups: BASE.map(([id, name, c, v], i): GroupSpec => ({
    id, name, code: id.toUpperCase() + "_", candidates: c, minSeats: 0,
    voterShare: Math.max(0, v - c) / VOTERS,
    loyalty: kind(i) === "bloc" ? 0.9 : 0, slate: kind(i) === "bloc" ? 0.9 : 0,
    prominent: kind(i) === "latent" ? 0 : Math.max(1, Math.round(c * 0.2)),
  })),
  blocLoyalty: 0.3, affinity, qualitySpread: 0.5, rankingDepth: CANDS,
  candidatesVote: true, seed,
});
const SEEDS = Array.from({ length: 60 }, (_, i) => i + 1);

/** Let a fraction of candidates ignore the advice: strike their self-vote. */
function partialCompliance(ballots: number[][], M: number, rate: number, rng: Rng): number[][] {
  return ballots.map((row, i) => {
    if (i >= M || rng.next() < rate) return row;
    const out = row.slice();
    out[i] = 0;
    for (let j = 0; j < out.length; j++) if (out[j] > 1) out[j] -= 1;
    return out;
  });
}

for (const rate of [1.0, 0.9, 0.75]) {
  console.log(`\n${"=".repeat(78)}\nپیروی از توصیه‌ی رای به خود: ${(100 * rate).toFixed(0)}٪`);
  console.log("گروه                  اعضا  نامزد  واقعی   ساده(F−c)   امن(F/V)   دقیق(F−s)  دقیق✓   امن✓");
  const T: Record<string, number[]> = {};
  for (const [id] of BASE) T[id] = [0, 0, 0, 0, 0, 0];
  for (const s of SEEDS) {
    const e = generateElectorate(cfg(s));
    const M = e.candidates.length;
    const b = partialCompliance(e.ballots, M, rate, new Rng(s * 7717));
    const fp = new Array(M).fill(0);
    b.forEach((row) => { const f = row.findIndex((x) => x === 1); if (f >= 0) fp[f]++; });

    BASE.forEach(([id, , c, v], gi) => {
      const mine = e.groups[gi].members as number[];
      const mineSet = new Set(mine);
      const F = mine.reduce((a, j) => a + fp[j], 0);
      // The register says the group has `v` members. How many of them actually
      // cast a ballot is a different number, and the bound divides by it.
      let realised = 0;
      e.voterGroup.forEach((vg: number) => { if (vg === gi) realised++; });
      const sVotes = mine.filter((j) => b[j][j] === 1).length;   // countable in aggregate
      // Truth: share of ALL members of the group whose first choice is one of their own.
      let mem = 0, own = 0;
      e.voterGroup.forEach((vg: number, vi: number) => {
        if (vg !== gi) return;
        mem++;
        const f = b[vi].findIndex((x: number) => x === 1);
        if (f >= 0 && mineSet.has(f)) own++;
      });
      const truth = mem ? own / mem : 0;
      // Register-based denominators (what a commission would actually have).
      const naive = Math.min(1, Math.max(0, (F - c) / Math.max(1, v - c)));
      // Assumption-free fallback: at most F voters in the whole electorate led
      // with one of this group's candidates, so at most F of its own members
      // did. Needs no self-vote count at all — only turnout.
      const safe = Math.min(1, F / Math.max(1, realised));
      // Turnout-corrected: divide by the members who really voted.
      const exact = Math.min(1, Math.max(0, (F - sVotes) / Math.max(1, realised - c)));
      const t = T[id];
      t[0] += truth; t[1] += naive; t[2] += safe; t[3] += exact;
      // The naive figure is only a legitimate upper bound if it is >= the truth
      // for the non-candidate members it claims to describe.
      let nonMem = 0, nonOwn = 0;
      e.voterGroup.forEach((vg: number, vi: number) => {
        if (vg !== gi || vi < M) return;
        nonMem++;
        const f = b[vi].findIndex((x: number) => x === 1);
        if (f >= 0 && mineSet.has(f)) nonOwn++;
      });
      const trueNon = nonMem ? nonOwn / nonMem : 0;
      const trueAll = mem ? own / mem : 0;
      // t[4]: is the exact bound valid? t[5]: is the assumption-free one valid?
      if (exact + 1e-9 >= trueNon) t[4]++;
      if (safe + 1e-9 >= trueAll) t[5]++;
    });
  }
  for (const [id, label, c, v] of BASE) {
    const t = T[id], n = SEEDS.length;
    const pc = (x: number) => `${(100 * x / n).toFixed(0)}٪`;
    console.log(`${label.padEnd(22)}${String(v).padStart(4)}${String(c).padStart(7)}` +
      `${pc(t[0]).padStart(8)}${pc(t[1]).padStart(12)}${pc(t[2]).padStart(11)}${pc(t[3]).padStart(12)}` +
      `${`${t[4]}/${n}`.padStart(9)}${`${t[5]}/${n}`.padStart(9)}`);
  }
}
console.log(`\nسهمیه ${QUOTA.toFixed(2)}؛ «ساده معتبر؟» = در چند انتخابات از ۶۰، کران ساده واقعن کران بالا بود.`);
