/**
 * The post-hoc top-up proposal, tested.
 *
 * The claim under examination: recount the SAME ballots with reserved floors for
 * the groups that were shut out, then ADD anyone newly elected to the existing
 * 36 rather than replacing anybody. Nobody loses a seat, the omission is
 * repaired, and no new vote is needed.
 *
 * The thing to measure is not whether the floors are met — the engine
 * guarantees that — but how much of the REST of the count moves when a floor is
 * imposed. A floored recount is not "the old result plus extras": the
 * elimination guard changes which candidate leaves at each stage, which changes
 * every transfer after it. Whatever the second count drops, the union keeps
 * anyway, and the size of that union is the real cost of the proposal.
 *
 * Two ways to do the top-up are compared:
 *   A. the proposal as written — union of the unconstrained 36 and the floored 36
 *   B. best-loser — keep the original count untouched and seat, for each
 *      shut-out group, the candidate of that group who survived longest in it
 */
import { generateElectorate } from "../src/sim/generate";
import type { GroupSpec, SimConfig } from "../src/sim/generate";
import { stv } from "../src/stv/stv";

const VOTERS = 114, SEATS = 36;
const SPEC: [string, string, number, number, number, string][] = [
  ["p1", "حزب ۱", 5, 8, 0.9, "bloc"], ["p2", "حزب ۲", 5, 8, 0.9, "bloc"],
  ["p3", "حزب ۳", 5, 8, 0.9, "bloc"], ["p4", "حزب ۴", 5, 8, 0.9, "bloc"],
  ["w", "بلوک زنان", 13, 24, 0.9, "bloc"],
  ["m1", "اقلیت الف", 3, 5, 0.9, "min"], ["m2", "اقلیت ب", 3, 5, 0.9, "min"],
  ["m3", "اقلیت پ", 2, 4, 0.9, "min"], ["m4", "اقلیت ت", 2, 4, 0.9, "min"],
  ["ind", "مستقل‌ها", 10, 20, 0.0, "free"], ["rest", "بی‌تشکل", 18, 20, 0.0, "free"],
  // A pair who share a category but nothing else: no outside voters, no
  // agreement to rank each other, no name recognition. This is the shape a
  // group has to have before the count actually leaves it out.
  ["tiny", "اقلیت بی‌پشتوانه", 2, 0, 0.0, "min"],
];
const CANDS = SPEC.reduce((s, r) => s + r[2], 0);
const G = SPEC.length, kind = (i: number) => SPEC[i][5];
const affinity = Array.from({ length: G }, (_, g) => Array.from({ length: G }, (_, h) => {
  if (g === h) return 1;
  if (kind(g) === "free" || kind(h) === "free") return 0;
  return kind(g) === "bloc" && kind(h) === "bloc" ? -0.6 : -0.3;
}));
const mkGroups = (floors: Record<string, number>): GroupSpec[] => SPEC.map(([id, name, c, v, loy]) => ({
  id, name, code: id.toUpperCase() + "_", candidates: c, minSeats: floors[id] ?? 0,
  voterShare: v / VOTERS, loyalty: loy, slate: loy > 0 ? 0.9 : 0, prominent: 1,
}));
const cfg = (seed: number, floors: Record<string, number> = {}): SimConfig => ({
  voters: VOTERS, seats: SEATS, groups: mkGroups(floors), blocLoyalty: 0.3, affinity,
  qualitySpread: 0.5, rankingDepth: CANDS, candidatesVote: true, seed,
});
const go = (e: any) => stv(e.ballots, e.candidates, { nseats: SEATS, ties: "f", groups: e.groups, seed: 1234 }) as any;

const SEEDS = Array.from({ length: 30 }, (_, i) => i + 1);
const gid = (e: any, c: number) => SPEC[e.candidateGroup[c]][0];

// The four small minorities are the groups a floor would be written for.
const TARGET = ["tiny"];

let dropped = 0, addedTotal = 0, addedOffTarget = 0, unionSize = 0, constraintsHit = 0;
let bestLoserSize = 0, agree = 0;
const droppedByGroup: Record<string, number> = {};
const addedByGroup: Record<string, number> = {};

for (const s of SEEDS) {
  const e0 = generateElectorate(cfg(s));
  const r0 = go(e0);
  const base = new Set<number>(r0.elected);

  // Step 3 of the proposal: a floor of (what they won) + 1 for each target
  // group — the post-hoc "they were short one seat" correction.
  const floors: Record<string, number> = {};
  for (const g of TARGET) {
    const won = r0.elected.filter((c: number) => gid(e0, c) === g).length;
    floors[g] = Math.min(won + 1, SPEC.find((r) => r[0] === g)![2]);
  }
  const e1 = generateElectorate(cfg(s, floors));   // same seed => same ballots
  const r1 = go(e1);
  const withFloor = new Set<number>(r1.elected);

  const drops = [...base].filter((c) => !withFloor.has(c));
  const adds = [...withFloor].filter((c) => !base.has(c));
  dropped += drops.length;
  addedTotal += adds.length;
  addedOffTarget += adds.filter((c) => !TARGET.includes(gid(e0, c))).length;
  for (const c of drops) droppedByGroup[gid(e0, c)] = (droppedByGroup[gid(e0, c)] ?? 0) + 1;
  for (const c of adds) addedByGroup[gid(e0, c)] = (addedByGroup[gid(e0, c)] ?? 0) + 1;
  unionSize += new Set([...base, ...withFloor]).size;
  constraintsHit += r1.constraints.length;

  // Method B: leave the count alone; for each target group seat the candidate
  // who survived longest in the ORIGINAL count — its own last word on them.
  const bl = new Set<number>(base);
  for (const g of TARGET) {
    const wanted = floors[g] - r0.elected.filter((c: number) => gid(e0, c) === g).length;
    if (wanted <= 0) continue;
    const survivors = (r0.eliminated as number[]).slice().reverse()
      .filter((c) => gid(e0, c) === g && !bl.has(c));
    for (let k = 0; k < wanted && k < survivors.length; k++) bl.add(survivors[k]);
  }
  bestLoserSize += bl.size;
  agree += [...bl].filter((c) => withFloor.has(c) || base.has(c)).length === bl.size ? 1 : 0;
}

const n = SEEDS.length;
let shutOut = 0;
for (const s of SEEDS) {
  const e = generateElectorate(cfg(s));
  if (go(e).elected.filter((c: number) => gid(e, c) === "tiny").length === 0) shutOut++;
}
console.log(`گروه بی‌پشتوانه در ${shutOut} از ${SEEDS.length} انتخابات هیچ کرسی نگرفت.`);
console.log(`۳۰ انتخابات، ۱۱۴ رای‌دهنده، ۷۳ نامزد، ۳۶ کرسی. کف برای: ${TARGET.join("، ")}`);
console.log(`\nالف) شمارش مجدد با کف، سپس اجتماع دو نتیجه (پیشنهاد به همان شکل که نوشته شده)`);
console.log(`  محدودیت کف در شمارش دوم فعال شد: ${(constraintsHit / n).toFixed(1)} بار در هر انتخابات`);
console.log(`  از ۳۶ منتخب اولیه، در شمارش دوم حذف شدند: ${(dropped / n).toFixed(1)} نفر`);
console.log(`  در شمارش دوم تازه انتخاب شدند:            ${(addedTotal / n).toFixed(1)} نفر`);
console.log(`    از این تازه‌واردها، متعلق به گروه‌های کف‌دار: ${((addedTotal - addedOffTarget) / n).toFixed(1)}`);
console.log(`    و متعلق به گروه‌هایی که کف نداشتند:          ${(addedOffTarget / n).toFixed(1)}`);
console.log(`  اندازه‌ی مجمع پس از اجتماع: ${(unionSize / n).toFixed(1)} نفر  (به‌جای ۳۶)`);
console.log(`\n  چه کسانی در شمارش دوم کنار گذاشته می‌شدند (و با اجتماع باز می‌مانند):`);
for (const [k, v] of Object.entries(droppedByGroup).sort((a, b) => b[1] - a[1]))
  console.log(`    ${k.padEnd(6)} ${(v / n).toFixed(2)}`);
console.log(`  و چه کسانی تازه وارد می‌شوند:`);
for (const [k, v] of Object.entries(addedByGroup).sort((a, b) => b[1] - a[1]))
  console.log(`    ${k.padEnd(6)} ${(v / n).toFixed(2)}`);
console.log(`\nب) بهترین بازنده: شمارش اول دست‌نخورده، برای هر گروه کف‌دار آخرین بازمانده‌اش`);
console.log(`  اندازه‌ی مجمع: ${(bestLoserSize / n).toFixed(1)} نفر`);
console.log(`  مواردی که این روش کسی بیرون از اجتماع روش الف اضافه کرد: ${n - agree}/${n}`);
