/**
 * How much of the result is the tie-break?
 *
 * Every figure reported so far used ties:"f" with tie-break seed 1234. With a
 * quota of 3.08 and vote totals that are small integers, ties should be common,
 * and one seed reused everywhere could be quietly carrying some of the result.
 * Three questions: how often ties arise, how deep the cascade has to go to
 * settle them, and whether the answers move when the rule or the seed changes.
 */
import { generateElectorate } from "../src/sim/generate";
import type { GroupSpec, SimConfig } from "../src/sim/generate";
import { stv } from "../src/stv/stv";
import type { TieMethod } from "../src/stv/types";

const VOTERS = 114, SEATS = 36;
const SPEC: [string, string, number, number, number, string][] = [
  ["p1", "حزب ۱", 5, 8, 0.9, "bloc"], ["p2", "حزب ۲", 5, 8, 0.9, "bloc"],
  ["p3", "حزب ۳", 5, 8, 0.9, "bloc"], ["p4", "حزب ۴", 5, 8, 0.9, "bloc"],
  ["w", "بلوک زنان", 13, 24, 0.9, "bloc"],
  ["m1", "اقلیت الف", 3, 5, 0.9, "min"], ["m2", "اقلیت ب", 3, 5, 0.9, "min"],
  ["m3", "اقلیت پ", 2, 4, 0.9, "min"], ["m4", "اقلیت ت", 2, 4, 0.9, "min"],
  ["ind", "مستقل‌ها", 10, 20, 0.0, "free"], ["rest", "بی‌تشکل", 20, 20, 0.0, "free"],
];
const CANDS = SPEC.reduce((s, r) => s + r[2], 0);
const G = SPEC.length, kind = (i: number) => SPEC[i][5];
const affinity = Array.from({ length: G }, (_, g) => Array.from({ length: G }, (_, h) => {
  if (g === h) return 1;
  if (kind(g) === "free" || kind(h) === "free") return 0;
  return kind(g) === "bloc" && kind(h) === "bloc" ? -0.6 : -0.3;
}));
const groups: GroupSpec[] = SPEC.map(([id, name, c, v, loy]) => ({
  id, name, code: id.toUpperCase() + "_", candidates: c, minSeats: 0,
  voterShare: v / VOTERS, loyalty: loy, slate: loy > 0 ? 0.9 : 0, prominent: 1,
}));
const cfg = (seed: number): SimConfig => ({
  voters: VOTERS, seats: SEATS, groups, blocLoyalty: 0.3, affinity,
  qualitySpread: 0.5, rankingDepth: CANDS, candidatesVote: true, seed,
});
const go = (e: any, ties: TieMethod, seed: number) =>
  stv(e.ballots, e.candidates, { nseats: SEATS, ties, groups: e.groups, seed }) as any;

const SEEDS = Array.from({ length: 30 }, (_, i) => i + 1);

console.log("۱. چند گره در هر انتخابات، و هرکدام با چه چیزی باز شد؟ (ties=f، بذر ۱۲۳۴)");
{
  const byRes: Record<string, number> = {}; let n = 0, elect = 0, elim = 0;
  for (const s of SEEDS) {
    const r = go(generateElectorate(cfg(s)), "f", 1234);
    n += r.ties.length;
    for (const t of r.ties) {
      byRes[t.resolution] = (byRes[t.resolution] ?? 0) + 1;
      if (t.purpose === "election") elect++; else elim++;
    }
  }
  console.log(`  میانگین گره در هر انتخابات: ${(n / SEEDS.length).toFixed(1)}  (انتخاب ${(elect / SEEDS.length).toFixed(1)}، حذف ${(elim / SEEDS.length).toFixed(1)})`);
  for (const [k, v] of Object.entries(byRes).sort((a, b) => b[1] - a[1])) {
    const label = { f: "پیش‌رو به‌تنهایی", fo: "پیش‌رو ناکام، روش ترتیبی حل کرد", fos: "هر دو ناکام، قرعه‌ی تصادفی" }[k] ?? k;
    console.log(`    ${k.padEnd(4)} ${label.padEnd(34)} ${(v / SEEDS.length).toFixed(1).padStart(5)} در هر انتخابات — ${(100 * v / n).toFixed(0)}%`);
  }
}

console.log("\n۲. آیا بذر قرعه نتیجه را عوض می‌کند؟ (ties=f، بذرهای متفاوت، بدنه ثابت)");
{
  const seeds = [1234, 7, 99, 20260901, 555];
  let diff = 0, pairs = 0, any = 0;
  for (const s of SEEDS) {
    const e = generateElectorate(cfg(s));
    const sets = seeds.map((t) => new Set<number>(go(e, "f", t).elected));
    let moved = 0;
    for (let i = 0; i < sets.length; i++) for (let j = i + 1; j < sets.length; j++) {
      const d = SEATS - [...sets[i]].filter((c) => sets[j].has(c)).length;
      diff += d; pairs++; moved = Math.max(moved, d);
    }
    if (moved > 0) any++;
  }
  console.log(`  میانگین اختلاف میان دو بذر: ${(diff / pairs).toFixed(2)} کرسی از ۳۶`);
  console.log(`  انتخاباتی که اصلن بذر در آن اثر داشت: ${any}/${SEEDS.length}`);
}

console.log("\n۳. آیا انتخاب قاعده‌ی گره‌گشایی نتیجه را عوض می‌کند؟ (f در برابر b در برابر o)");
{
  let fb = 0, fo = 0, anyDiff = 0;
  for (const s of SEEDS) {
    const e = generateElectorate(cfg(s));
    const F = new Set<number>(go(e, "f", 1234).elected);
    const B = new Set<number>(go(e, "b", 1234).elected);
    const O = new Set<number>(go(e, "o", 1234).elected);
    const dfb = SEATS - [...F].filter((c) => B.has(c)).length;
    const dfo = SEATS - [...F].filter((c) => O.has(c)).length;
    fb += dfb; fo += dfo;
    if (dfb || dfo) anyDiff++;
  }
  console.log(`  f در برابر b: ${(fb / SEEDS.length).toFixed(2)} کرسی اختلاف`);
  console.log(`  f در برابر o: ${(fo / SEEDS.length).toFixed(2)} کرسی اختلاف`);
  console.log(`  انتخاباتی که قاعده در آن اثر داشت: ${anyDiff}/${SEEDS.length}`);
}

console.log("\n۴. اگر قاعده اثر دارد، به سود چه کسی؟ کرسی هر گروه زیر سه قاعده");
{
  const HEAD = " ".repeat(10) + SPEC.map(([id]) => id.padStart(6)).join("");
  console.log(HEAD);
  for (const ties of ["f", "b", "o"] as TieMethod[]) {
    const a = Object.fromEntries(SPEC.map(([id]) => [id, 0])) as Record<string, number>;
    for (const s of SEEDS) {
      const e = generateElectorate(cfg(s));
      for (const c of go(e, ties, 1234).elected) a[SPEC[e.candidateGroup[c]][0]]++;
    }
    console.log(`  ${ties}       `.slice(0, 10) + SPEC.map(([id]) => (a[id] / SEEDS.length).toFixed(1).padStart(6)).join(""));
  }
}

/**
 * The baseline ballots run to full depth, which gives the Ordered method a rich
 * preference profile to separate people with. Truncated ballots are where the
 * cascade could plausibly fall through to the random draw — so check there too.
 */
console.log("\n۵. با برگه‌های کوتاه‌شده: آیا قرعه‌ی تصادفی وارد می‌شود؟");
for (const d of [3, 5, 8, 12, 36]) {
  const byRes: Record<string, number> = {}; let n = 0, seedDiff = 0;
  for (const s of SEEDS) {
    const e = generateElectorate({ ...cfg(s), rankingDepth: d });
    const r = go(e, "f", 1234);
    n += r.ties.length;
    for (const t of r.ties) byRes[t.resolution] = (byRes[t.resolution] ?? 0) + 1;
    const alt = new Set<number>(go(e, "f", 99).elected);
    seedDiff += SEATS - r.elected.filter((c: number) => alt.has(c)).length;
  }
  const parts = Object.entries(byRes).sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${k} ${(100 * v / n).toFixed(0)}%`).join("، ");
  console.log(`  عمق ${String(d).padStart(2)}: ${(n / SEEDS.length).toFixed(1).padStart(5)} گره — ${parts.padEnd(22)} — اثر بذر: ${(seedDiff / SEEDS.length).toFixed(2)} کرسی`);
}
