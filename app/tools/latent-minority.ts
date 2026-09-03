/**
 * A group that exists but does not know it is a group.
 *
 * Its members are real, they are in the room, and they vote. What they lack is
 * the awareness of being a minority and the organisation that would follow from
 * it: nobody ranks a fellow member because they are a fellow member, and nobody
 * outside recognises them as a bloc worth ranking either. They are a category
 * in the world and an absence on the ballot.
 *
 * Two corrections to the earlier model are made here, both of which had been
 * quietly protecting small groups:
 *
 *   1. Name recognition now scales with the size of the field a group puts up,
 *      instead of one known name per group regardless of size. Giving a
 *      two-candidate minority the same single prominent name as a twenty-
 *      candidate bloc made half its field famous and 5% of theirs.
 *   2. The latent group gets no name recognition at all, which is what being
 *      unrecognised as a group means.
 *
 * The question: does organisation alone decide whether they are seated, holding
 * their numbers, their votes and the counting rule fixed?
 */
import { generateElectorate } from "../src/sim/generate";
import type { GroupSpec, SimConfig } from "../src/sim/generate";
import { stv } from "../src/stv/stv";

const VOTERS = 114, SEATS = 36;

//                id      label              cands voters kind
const BASE: [string, string, number, number, string][] = [
  ["p1", "حزب ۱", 5, 8, "bloc"], ["p2", "حزب ۲", 5, 8, "bloc"],
  ["p3", "حزب ۳", 5, 8, "bloc"], ["p4", "حزب ۴", 5, 8, "bloc"],
  ["w", "بلوک زنان", 13, 24, "bloc"],
  ["m1", "اقلیت سازمان‌یافته الف", 3, 5, "min"], ["m2", "اقلیت سازمان‌یافته ب", 3, 5, "min"],
  ["lat", "اقلیت نهفته", 3, 6, "latent"],
  ["ind", "مستقل‌ها", 10, 20, "free"], ["rest", "بی‌تشکل", 21, 22, "free"],
];
const CANDS = BASE.reduce((s, r) => s + r[2], 0);
const G = BASE.length, kind = (i: number) => BASE[i][4];
const affinity = Array.from({ length: G }, (_, g) => Array.from({ length: G }, (_, h) => {
  if (g === h) return 1;
  if (kind(g) === "bloc" && kind(h) === "bloc") return -0.6;
  if (kind(g) === "free" || kind(h) === "free") return 0;
  // Nobody is hostile to a group they have not noticed exists.
  if (kind(g) === "latent" || kind(h) === "latent") return 0;
  return -0.3;
}));

/**
 * `aware` is the whole experiment: whether the latent group behaves as a bloc.
 * `fameScalesWithSize` switches between the old modelling error and the fix.
 */
function groupsFor(aware: boolean, fameScalesWithSize: boolean): GroupSpec[] {
  return BASE.map(([id, name, c, v], i) => {
    const organised = kind(i) === "bloc" || kind(i) === "min" || (kind(i) === "latent" && aware);
    return {
      id, name, code: id.toUpperCase() + "_", candidates: c, minSeats: 0,
      voterShare: v / VOTERS,
      loyalty: organised ? 0.9 : 0,
      slate: organised ? 0.9 : 0,
      // An unrecognised group has no known names, aware of itself or not.
      prominent: kind(i) === "latent" ? 0
        : fameScalesWithSize ? Math.max(1, Math.round(c * 0.2)) : 1,
    };
  });
}
const cfg = (seed: number, aware: boolean, scaled: boolean): SimConfig => ({
  voters: VOTERS, seats: SEATS, groups: groupsFor(aware, scaled), blocLoyalty: 0.3,
  affinity, qualitySpread: 0.5, rankingDepth: CANDS, candidatesVote: true, seed,
});
const go = (e: any) => stv(e.ballots, e.candidates, { nseats: SEATS, ties: "f", groups: e.groups, seed: 1234 }) as any;
const SEEDS = Array.from({ length: 50 }, (_, i) => i + 1);
const gid = (e: any, c: number) => BASE[e.candidateGroup[c]][0];

console.log(`${VOTERS} رای‌دهنده، ${CANDS} نامزد، ${SEATS} کرسی. «اقلیت نهفته»: ۳ نامزد، ۶ عضو (= ۱٫۹ سهمیه).`);
console.log("۵۰ انتخابات در هر ردیف.\n");

console.log("سرنوشت اقلیت نهفته:");
console.log("مدل شهرت            آگاه از اقلیت‌بودن؟   میانگین کرسی   بی‌کرسی");
for (const scaled of [false, true]) {
  for (const aware of [true, false]) {
    let seats = 0, zero = 0;
    for (const s of SEEDS) {
      const e = generateElectorate(cfg(s, aware, scaled));
      const n = go(e).elected.filter((c: number) => gid(e, c) === "lat").length;
      seats += n; if (n === 0) zero++;
    }
    const fame = scaled ? "متناسب با اندازه" : "یکسان (مدل قبلی)";
    console.log(`${fame.padEnd(20)} ${(aware ? "آری" : "خیر").padEnd(20)} ${(seats / SEEDS.length).toFixed(2).padStart(11)} ${`${zero}/${SEEDS.length}`.padStart(10)}`);
  }
}

console.log("\nهمین دو تصحیح، بر سر اقلیت‌های سازمان‌یافته چه می‌آورد؟");
console.log("مدل شهرت              اقلیت الف   اقلیت ب   مستقل‌ها   بی‌کرسی‌شدن اقلیت‌ها");
for (const scaled of [false, true]) {
  const t: Record<string, number> = { m1: 0, m2: 0, ind: 0 }; let zero = 0;
  for (const s of SEEDS) {
    const e = generateElectorate(cfg(s, true, scaled));
    const won = go(e).elected;
    for (const k of Object.keys(t)) t[k] += won.filter((c: number) => gid(e, c) === k).length;
    for (const k of ["m1", "m2"]) if (won.filter((c: number) => gid(e, c) === k).length === 0) zero++;
  }
  const fame = scaled ? "متناسب با اندازه" : "یکسان (مدل قبلی)";
  console.log(`${fame.padEnd(22)} ${(t.m1 / SEEDS.length).toFixed(2).padStart(9)} ${(t.m2 / SEEDS.length).toFixed(2).padStart(9)} ${(t.ind / SEEDS.length).toFixed(2).padStart(10)} ${`${zero}/${2 * SEEDS.length}`.padStart(22)}`);
}

/**
 * Would the majoritarian count the critics want have saved them?
 *
 * The claim on the table is that approval or block voting would have brought
 * the unrepresented back. A latent group is the hardest case for that claim:
 * being nobody's first preference is what sinks them under STV, and being
 * nobody's *anything* is what would sink them under approval.
 */
function blockVote(b: number[][], n: number): number[] {
  const t = new Array(n).fill(0);
  for (const row of b) row.forEach((r, j) => { if (r >= 1 && r <= SEATS) t[j]++; });
  return t.map((v, j) => [v, j] as const).sort((a, c) => c[0] - a[0] || a[1] - c[1])
    .slice(0, SEATS).map(([, j]) => j);
}
console.log("\nآیا رای اکثریتی/تاییدی اقلیت نهفته را نجات می‌داد؟ (شهرت متناسب با اندازه)");
console.log("آگاه؟   روش شمارش    میانگین کرسی   بی‌کرسی");
for (const aware of [true, false]) {
  for (const method of ["STV", "اکثریتی"] as const) {
    let seats = 0, zero = 0;
    for (const s of SEEDS) {
      const e = generateElectorate(cfg(s, aware, true));
      const won = method === "STV" ? go(e).elected : blockVote(e.ballots, e.candidates.length);
      const n = won.filter((c: number) => gid(e, c) === "lat").length;
      seats += n; if (n === 0) zero++;
    }
    console.log(`${(aware ? "آری" : "خیر").padEnd(8)}${method.padEnd(12)}${(seats / SEEDS.length).toFixed(2).padStart(12)}${`${zero}/${SEEDS.length}`.padStart(10)}`);
  }
}

/**
 * The previous block is a real point against the proposal: for a latent group,
 * majoritarian counting does better than STV. But majoritarian counting has a
 * condition attached that STV does not — it holds only while nobody organises.
 * Here the four parties and the women's bloc circulate a joint 36-name list and
 * `f` voters follow it, which is the ordinary thing for organised people to do.
 */
function withList(e: any, f: number): number[][] {
  const coalition = ["p1", "p2", "p3", "p4", "w"];
  const listed = e.candidates.map((_: string, j: number) => j)
    .filter((j: number) => coalition.includes(gid(e, j)));
  for (let j = 0; listed.length < SEATS; j++) if (gid(e, j) === "rest") listed.push(j);
  const pool = e.ballots.map((_: any, i: number) => i)
    .sort((a: number, b: number) => Number(!coalition.includes(BASE[e.voterGroup[b]][0])) -
                                    Number(!coalition.includes(BASE[e.voterGroup[a]][0])) || a - b)
    .slice(0, f);
  const follows = new Set(pool);
  return e.ballots.map((row: number[], i: number) => {
    if (!follows.has(i)) return row;
    const out = new Array(e.candidates.length).fill(0);
    listed.forEach((j: number, k: number) => (out[j] = k + 1));
    row.map((r, j) => [r, j] as const).filter(([r, j]) => r > 0 && out[j] === 0)
      .sort((a, b) => a[0] - b[0]).forEach(([, j], k) => (out[j] = SEATS + k + 1));
    return out;
  });
}
console.log("\nهمان اقلیت نهفته و ناآگاه، وقتی نیمی از مجمع یک لیست ۳۶ نفره را دنبال کند:");
console.log("پیروان لیست   روش شمارش    میانگین کرسی   بی‌کرسی");
for (const f of [0, 30, 57]) {
  for (const method of ["STV", "اکثریتی"] as const) {
    let seats = 0, zero = 0;
    for (const s of SEEDS) {
      const e = generateElectorate(cfg(s, false, true));
      const b = withList(e, f);
      const won = method === "STV"
        ? (stv(b, e.candidates, { nseats: SEATS, ties: "f", groups: e.groups, seed: 1234 }) as any).elected
        : blockVote(b, e.candidates.length);
      const n = won.filter((c: number) => gid(e, c) === "lat").length;
      seats += n; if (n === 0) zero++;
    }
    console.log(`${String(f).padEnd(14)}${method.padEnd(12)}${(seats / SEEDS.length).toFixed(2).padStart(12)}${`${zero}/${SEEDS.length}`.padStart(10)}`);
  }
}
