/**
 * What if several groups turn out to have been shut out, not one?
 *
 * The 37-member figure came from flooring a single category. If the commission
 * finds four or five, the question is whether the method degrades: does each
 * extra floor cost another displaced member, do the side-effect additions pile
 * up, and does the final number stay something the assembly can be told in
 * advance?
 *
 * Four latent groups here, each with members and candidates but no awareness of
 * being a group: nobody ranks a fellow member for being one, and nobody outside
 * recognises them. Floors are applied only to those that actually won nothing,
 * exactly as the proposal specifies.
 */
import { generateElectorate } from "../src/sim/generate";
import type { GroupSpec, SimConfig } from "../src/sim/generate";
import { stv } from "../src/stv/stv";

const VOTERS = 114, SEATS = 36;
//                id      label          cands voters kind
const BASE: [string, string, number, number, string][] = [
  ["p1", "حزب ۱", 5, 8, "bloc"], ["p2", "حزب ۲", 5, 8, "bloc"],
  ["p3", "حزب ۳", 5, 8, "bloc"], ["p4", "حزب ۴", 5, 8, "bloc"],
  ["w", "بلوک زنان", 13, 24, "bloc"],
  ["L1", "نهفته ۱", 3, 5, "latent"], ["L2", "نهفته ۲", 3, 5, "latent"],
  ["L3", "نهفته ۳", 3, 5, "latent"], ["L4", "نهفته ۴", 3, 5, "latent"],
  ["ind", "مستقل‌ها", 8, 15, "free"], ["rest", "بی‌تشکل", 20, 20, "free"],
];
const CANDS = BASE.reduce((s, r) => s + r[2], 0);
const LATENT = BASE.filter((r) => r[4] === "latent").map((r) => r[0]);
const G = BASE.length, kind = (i: number) => BASE[i][4];
const affinity = Array.from({ length: G }, (_, g) => Array.from({ length: G }, (_, h) => {
  if (g === h) return 1;
  if (kind(g) === "bloc" && kind(h) === "bloc") return -0.6;
  if (kind(g) === "free" || kind(h) === "free" || kind(g) === "latent" || kind(h) === "latent") return 0;
  return -0.3;
}));
const mk = (floors: Record<string, number>): GroupSpec[] => BASE.map(([id, name, c, v], i) => ({
  id, name, code: id.toUpperCase() + "_", candidates: c, minSeats: floors[id] ?? 0,
  voterShare: v / VOTERS,
  loyalty: kind(i) === "bloc" ? 0.9 : 0, slate: kind(i) === "bloc" ? 0.9 : 0,
  prominent: kind(i) === "latent" ? 0 : Math.max(1, Math.round(c * 0.2)),
}));
const cfg = (seed: number, floors: Record<string, number> = {}): SimConfig => ({
  voters: VOTERS, seats: SEATS, groups: mk(floors), blocLoyalty: 0.3, affinity,
  qualitySpread: 0.5, rankingDepth: CANDS, candidatesVote: true, seed,
});
const go = (e: any) => stv(e.ballots, e.candidates, { nseats: SEATS, ties: "f", groups: e.groups, seed: 1234 }) as any;
const gid = (e: any, c: number) => BASE[e.candidateGroup[c]][0];
const SEEDS = Array.from({ length: 50 }, (_, i) => i + 1);

// How many of the four end up shut out, and how often.
const dist = [0, 0, 0, 0, 0];
const rows: Record<number, { n: number; drop: number; add: number; off: number; union: number; bl: number }> = {};
for (let k = 0; k <= 4; k++) rows[k] = { n: 0, drop: 0, add: 0, off: 0, union: 0, bl: 0 };

for (const s of SEEDS) {
  const e0 = generateElectorate(cfg(s));
  const r0 = go(e0);
  const base = new Set<number>(r0.elected);
  const shut = LATENT.filter((g) => !r0.elected.some((c: number) => gid(e0, c) === g));
  dist[shut.length]++;
  const R = rows[shut.length];
  R.n++;
  if (shut.length === 0) { R.union += SEATS; R.bl += SEATS; continue; }

  const floors = Object.fromEntries(shut.map((g) => [g, 1]));
  const e1 = generateElectorate(cfg(s, floors));   // same seed, same ballots
  const withFloor = new Set<number>(go(e1).elected);
  const drops = [...base].filter((c) => !withFloor.has(c));
  const adds = [...withFloor].filter((c) => !base.has(c));
  R.drop += drops.length;
  R.add += adds.length;
  R.off += adds.filter((c) => !shut.includes(gid(e0, c))).length;
  R.union += new Set([...base, ...withFloor]).size;

  // The simpler variant: each shut-out group's longest survivor in count one.
  const bl = new Set<number>(base);
  for (const g of shut) {
    const last = (r0.eliminated as number[]).slice().reverse().find((c) => gid(e0, c) === g);
    if (last !== undefined) bl.add(last);
  }
  R.bl += bl.size;
}

console.log(`${VOTERS} رای‌دهنده، ${CANDS} نامزد، ${SEATS} کرسی، ۴ گروه نهفته، ۵۰ انتخابات.\n`);
console.log("چند گروه از چهار گروه نهفته بی‌کرسی می‌مانند؟");
dist.forEach((n, k) => console.log(`  ${k} گروه: ${n} بار از ۵۰  (${(100 * n / 50).toFixed(0)}٪)`));
console.log(`  میانگین گروه‌های بی‌کرسی: ${(dist.reduce((a, n, k) => a + n * k, 0) / 50).toFixed(2)}`);

console.log("\nوقتی k گروه کف می‌گیرند:");
console.log("k   موارد   جابه‌جا از ۳۶   تازه‌وارد   از گروه‌های بی‌کف   منتخبین (اجتماع)   منتخبین (بهترین بازنده)");
for (let k = 1; k <= 4; k++) {
  const R = rows[k];
  if (!R.n) continue;
  console.log(`${k}${String(R.n).padStart(8)}${(R.drop / R.n).toFixed(1).padStart(15)}${(R.add / R.n).toFixed(1).padStart(12)}` +
    `${(R.off / R.n).toFixed(1).padStart(20)}${(R.union / R.n).toFixed(1).padStart(20)}${(R.bl / R.n).toFixed(1).padStart(25)}`);
}
const totN = Object.values(rows).reduce((a, r) => a + r.n, 0);
const totU = Object.values(rows).reduce((a, r) => a + r.union, 0);
const totB = Object.values(rows).reduce((a, r) => a + r.bl, 0);
console.log(`\nروی همه‌ی ۵۰ انتخابات: منتخبین با اجتماع ${(totU / totN).toFixed(1)} نفر، با بهترین بازنده ${(totB / totN).toFixed(1)} نفر.`);
