/**
 * Groups smaller than one quota.
 *
 * A quota here is 3.08 votes, so four members can seat somebody unaided and
 * three cannot. But a community that is a minority in the society this body
 * claims to sample may hold only one or two seats in it — and holds only one or
 * two *because* it was under-represented to begin with. Measuring their
 * entitlement by their share of this membership reads the symptom as the
 * diagnosis.
 *
 * What is measured: how often groups of each size are shut out, and what a floor
 * for a sub-quota group costs the rest of the count.
 */
import { generateElectorate } from "../src/sim/generate";
import type { GroupSpec, SimConfig } from "../src/sim/generate";
import { stv } from "../src/stv/stv";

const VOTERS = 114, SEATS = 36, QUOTA = VOTERS / (SEATS + 1);

//              id    label      cands  members(total)  kind
const BASE: [string, string, number, number, string][] = [
  ["p1", "حزب ۱", 5, 8, "bloc"], ["p2", "حزب ۲", 5, 8, "bloc"],
  ["p3", "حزب ۳", 5, 8, "bloc"], ["p4", "حزب ۴", 5, 8, "bloc"],
  ["w", "بلوک زنان", 13, 24, "bloc"],
  // Latent communities, from comfortably above a quota down to a single pair.
  ["s6", "جامعه‌ی ۶ نفره", 3, 6, "latent"],
  ["s4", "جامعه‌ی ۴ نفره", 2, 4, "latent"],
  ["s3", "جامعه‌ی ۳ نفره", 2, 3, "latent"],
  ["s2", "جامعه‌ی ۲ نفره", 2, 2, "latent"],
  ["ind", "مستقل‌ها", 8, 14, "free"], ["rest", "بی‌تشکل", 23, 24, "free"],
];
const CANDS = BASE.reduce((s, r) => s + r[2], 0);
const SUB = ["s6", "s4", "s3", "s2"];
const G = BASE.length, kind = (i: number) => BASE[i][4];
const members = (id: string) => BASE.find((r) => r[0] === id)![3];
const affinity = Array.from({ length: G }, (_, g) => Array.from({ length: G }, (_, h) =>
  g === h ? 1 : (kind(g) === "bloc" && kind(h) === "bloc" ? -0.6 : 0)));
const mk = (floors: Record<string, number>): GroupSpec[] => BASE.map(([id, name, c, v], i) => ({
  id, name, code: id.toUpperCase() + "_", candidates: c, minSeats: floors[id] ?? 0,
  // Members beyond the candidates themselves are the group's outside voters.
  voterShare: Math.max(0, v - c) / VOTERS,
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

console.log(`${VOTERS} رای‌دهنده، ${CANDS} نامزد، ${SEATS} کرسی. سهمیه = ${QUOTA.toFixed(2)} رای.\n`);
console.log("۱. گروه‌ها به تفکیک اندازه: چند بار بی‌کرسی می‌مانند؟");
console.log("  گروه            اعضا   سهمیه‌ای که دارند   میانگین کرسی   بی‌کرسی");
{
  const seats: Record<string, number> = {}, zero: Record<string, number> = {};
  for (const g of SUB) { seats[g] = 0; zero[g] = 0; }
  for (const s of SEEDS) {
    const e = generateElectorate(cfg(s));
    const won = go(e).elected;
    for (const g of SUB) {
      const n = won.filter((c: number) => gid(e, c) === g).length;
      seats[g] += n; if (n === 0) zero[g]++;
    }
  }
  for (const g of SUB) {
    const m = members(g);
    console.log(`  ${BASE.find((r) => r[0] === g)![1].padEnd(16)}${String(m).padStart(4)}` +
      `${(m / QUOTA).toFixed(2).padStart(18)}${(seats[g] / SEEDS.length).toFixed(2).padStart(15)}` +
      `${`${zero[g]}/${SEEDS.length}`.padStart(11)}`);
  }
}

console.log("\n۲. کف گذاشتن برای گروه زیرسهمیه چه هزینه‌ای دارد؟");
console.log("   (کف = ۱ برای هر گروهی که در آن انتخابات بی‌کرسی مانده)");
console.log("  معیار مشمولیت              کف‌ها   جابه‌جا از ۳۶   منتخبین نهایی");
for (const [label, eligible] of [
  ["فقط ≥ ۴ عضو (یک سهمیه)", (g: string) => members(g) >= 4],
  ["≥ ۳ عضو", (g: string) => members(g) >= 3],
  ["هر جامعه‌ی شناخته‌شده", () => true],
] as [string, (g: string) => boolean][]) {
  let nFloor = 0, drop = 0, union = 0, n = 0;
  for (const s of SEEDS) {
    const e0 = generateElectorate(cfg(s));
    const r0 = go(e0);
    const base = new Set<number>(r0.elected);
    const shut = SUB.filter((g) => eligible(g) && !r0.elected.some((c: number) => gid(e0, c) === g));
    nFloor += shut.length; n++;
    if (!shut.length) { union += SEATS; continue; }
    const e1 = generateElectorate(cfg(s, Object.fromEntries(shut.map((g) => [g, 1]))));
    const wf = new Set<number>(go(e1).elected);
    drop += [...base].filter((c) => !wf.has(c)).length;
    union += new Set([...base, ...wf]).size;
  }
  console.log(`  ${label.padEnd(26)}${(nFloor / n).toFixed(2).padStart(7)}${(drop / n).toFixed(2).padStart(15)}${(union / n).toFixed(1).padStart(16)}`);
}
