/**
 * The circulating proposal, tested on its own terms.
 *
 * The proposal: for each membership group with k seats, take the top k names on
 * every STV ballot, give each one vote, tally, and add the top k who STV did not
 * elect. No re-vote, no removals.
 *
 * Four things are measured, each answering an objection the proposal does not:
 *   1. Who the overlay actually adds — which groups gain the extra seats.
 *   2. Whether it reaches the people it is meant to help.
 *   3. What it does to voters who ranked fewer names than k, since under a
 *      plurality tally the length of a ballot IS its voting power.
 *   4. Whether the voters it empowers are the ones already represented.
 */
import { generateElectorate } from "../src/sim/generate";
import type { GroupSpec, SimConfig } from "../src/sim/generate";
import { stv } from "../src/stv/stv";
import { Rng } from "../src/stv/rng";
import type { Ballots } from "../src/stv/types";

const VOTERS = 114, SEATS = 36;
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
  if (kind(g) === "latent" || kind(h) === "latent") return 0;
  return -0.3;
}));
const groups: GroupSpec[] = BASE.map(([id, name, c, v], i) => {
  const organised = kind(i) === "bloc" || kind(i) === "min";
  return { id, name, code: id.toUpperCase() + "_", candidates: c, minSeats: 0,
    voterShare: v / VOTERS, loyalty: organised ? 0.9 : 0, slate: organised ? 0.9 : 0,
    prominent: kind(i) === "latent" ? 0 : Math.max(1, Math.round(c * 0.2)) };
});
const cfg = (seed: number): SimConfig => ({
  voters: VOTERS, seats: SEATS, groups, blocLoyalty: 0.3, affinity,
  qualitySpread: 0.5, rankingDepth: CANDS, candidatesVote: true, seed,
});
const runStv = (b: Ballots, e: any) =>
  stv(b, e.candidates, { nseats: SEATS, ties: "f", groups: e.groups, seed: 1234 }) as any;
const plurality = (b: Ballots, k: number): number[] => {
  const t = new Array(CANDS).fill(0);
  for (const row of b) row.forEach((r, j) => { if (r >= 1 && r <= k) t[j]++; });
  return t.map((v, j) => [v, j] as const).sort((a, c) => c[0] - a[0] || a[1] - c[1])
    .slice(0, k).map(([, j]) => j);
};
/** Real ballots are not all the same length. Give each voter their own depth. */
function varyDepth(b: Ballots, rng: Rng, lo: number, hi: number): [Ballots, number[]] {
  const depths: number[] = [];
  const out = b.map((row) => {
    const d = lo + Math.floor(rng.next() * (hi - lo + 1));
    depths.push(d);
    return row.map((r) => (r > d ? 0 : r));
  });
  return [out, depths];
}
const SEEDS = Array.from({ length: 50 }, (_, i) => i + 1);
const gid = (e: any, c: number) => BASE[e.candidateGroup[c]][0];
const acc = () => Object.fromEntries(BASE.map(([id]) => [id, 0])) as Record<string, number>;

console.log(`${VOTERS} رای‌دهنده، ${CANDS} نامزد، ${SEATS} کرسی، ۵۰ انتخابات.\n`);

console.log("۱. روکش اکثریتی چه کسانی را اضافه می‌کند؟ (همه‌ی برگه‌ها کامل)");
{
  const added = acc(), stvSeats = acc(); let nAdded = 0, latAdded = 0, latHad = 0;
  for (const s of SEEDS) {
    const e = generateElectorate(cfg(s));
    const won = new Set<number>(runStv(e.ballots, e).elected);
    for (const c of won) stvSeats[gid(e, c)]++;
    const extra = plurality(e.ballots, SEATS).filter((c) => !won.has(c));
    nAdded += extra.length;
    for (const c of extra) added[gid(e, c)]++;
    if ([...won].some((c) => gid(e, c) === "lat")) latHad++;
    if (extra.some((c) => gid(e, c) === "lat")) latAdded++;
  }
  console.log(`  افراد افزوده‌شده: ${(nAdded / SEEDS.length).toFixed(1)} نفر در هر انتخابات`);
  console.log(`  ${"گروه".padEnd(24)}${"کرسی از STV".padStart(12)}${"افزوده".padStart(10)}${"سهم از افزوده‌ها".padStart(18)}`);
  for (const [id, name] of BASE.map((r) => [r[0], r[1]] as const)) {
    const a = added[id] / SEEDS.length;
    console.log(`  ${name.padEnd(24)}${(stvSeats[id] / SEEDS.length).toFixed(1).padStart(12)}${a.toFixed(2).padStart(10)}${(100 * added[id] / nAdded).toFixed(0).padStart(17)}٪`);
  }
  console.log(`  اقلیت نهفته: در ${latHad}/${SEEDS.length} انتخابات از STV کرسی داشت؛ روکش در ${latAdded}/${SEEDS.length} به او کرسی داد.`);
  const blocIds = ["p1","p2","p3","p4","w"];
  const blocStv = blocIds.reduce((a,k)=>a+stvSeats[k],0)/SEEDS.length;
  const blocAdd = blocIds.reduce((a,k)=>a+added[k],0)/SEEDS.length;
  const total = SEATS + nAdded/SEEDS.length;
  console.log(`  سهم احزاب و بلوک‌ها: پیش از روکش ${blocStv.toFixed(1)}/36 = ${(100*blocStv/SEATS).toFixed(1)}٪` +
    ` — پس از روکش ${(blocStv+blocAdd).toFixed(1)}/${total.toFixed(1)} = ${(100*(blocStv+blocAdd)/total).toFixed(1)}٪`);
}

console.log("\n۲. وقتی برگه‌ها هم‌طول نیستند: قدرت رای هر کس چقدر می‌شود؟");
{
  for (const [lo, hi] of [[5, 36], [3, 73], [10, 73]] as [number, number][]) {
    let diff = 0, powMin = 0, powMax = 0;
    for (const s of SEEDS) {
      const e = generateElectorate(cfg(s));
      const rng = new Rng(s * 31337);
      const [bv, depths] = varyDepth(e.ballots, rng, lo, hi);
      const real = new Set(plurality(bv, SEATS));
      // The same ballots, but every voter cut to the shortest ballot cast — the
      // only way a plurality tally gives everyone equal weight.
      const floor = Math.min(...depths);
      const equal = new Set(plurality(bv.map((r) => r.map((x) => (x > floor ? 0 : x))), SEATS));
      diff += SEATS - [...real].filter((c) => equal.has(c)).length;
      const p = depths.map((d) => Math.min(d, SEATS));
      powMin += Math.min(...p); powMax += Math.max(...p);
    }
    console.log(`  عمق برگه‌ها بین ${lo} تا ${hi}: کم‌رای‌ترین رای‌دهنده ${(powMin / SEEDS.length).toFixed(0)} رای، ` +
      `پررای‌ترین ${(powMax / SEEDS.length).toFixed(0)} رای — نسبت ${((powMax) / (powMin)).toFixed(1)} برابر`);
    console.log(`     ${(diff / SEEDS.length).toFixed(1)} کرسی از ۳۶ صرفن به‌خاطر تفاوت طول برگه‌ها جابه‌جا می‌شود`);
  }
}

console.log("\n۳. آیا رای‌دهندگانی که روکش تقویتشان می‌کند، همان‌هایی نیستند که قبلن نماینده گرفتند؟");
{
  let repBoth = 0, repStvOnly = 0, unrepGain = 0, repGain = 0, nv = 0;
  for (const s of SEEDS) {
    const e = generateElectorate(cfg(s));
    const won = new Set<number>(runStv(e.ballots, e).elected);
    const extra = new Set(plurality(e.ballots, SEATS).filter((c) => !won.has(c)));
    e.ballots.forEach((row: number[]) => {
      nv++;
      // Did the STV count already seat this voter's first preference?
      const first = row.findIndex((r) => r === 1);
      const already = first >= 0 && won.has(first);
      const gained = row.some((r, j) => r >= 1 && r <= SEATS && extra.has(j));
      if (already) { repBoth++; if (gained) repGain++; }
      else { repStvOnly++; if (gained) unrepGain++; }
    });
  }
  console.log(`  رای‌دهندگانی که STV اولویت اولشان را نشاند: ${(100 * repBoth / nv).toFixed(0)}٪`);
  console.log(`    از این‌ها، ${(100 * repGain / repBoth).toFixed(0)}٪ از روکش نماینده‌ی بیش‌تری هم گرفتند`);
  console.log(`  رای‌دهندگانی که اولویت اولشان نشسته نشد: ${(100 * repStvOnly / nv).toFixed(0)}٪`);
  console.log(`    از این‌ها، ${(100 * unrepGain / repStvOnly).toFixed(0)}٪ از روکش نماینده گرفتند`);
}

/**
 * The argument that survives even if every ballot was the same length.
 *
 * Under STV a preference far down the ballot is nearly inert: it does work only
 * if everything above it is already settled. Voters know this, which is why the
 * tail of an STV ballot is filled in loosely. Under a plurality tally every mark
 * inside the cut-off is a full vote, cast at the same weight as the first.
 *
 * So: keep the first k preferences exactly as cast, scramble everything behind
 * them, and ask each rule how much of its result was resting on the tail.
 */
function scrambleTail(b: Ballots, k: number, rng: Rng): Ballots {
  return b.map((row) => {
    const tail = row.map((r, j) => [r, j] as const).filter(([r]) => r > k);
    const ranks = tail.map(([r]) => r);
    for (let i = ranks.length - 1; i > 0; i--) {
      const j = Math.floor(rng.next() * (i + 1)); [ranks[i], ranks[j]] = [ranks[j], ranks[i]];
    }
    const out = row.slice();
    tail.forEach(([, j], i) => (out[j] = ranks[i]));
    return out;
  });
}
console.log("\n۴. ترجیح‌های پایین برگه: هر روش چقدر به آن‌ها تکیه دارد؟");
console.log("   (‏k ترجیح اول دست‌نخورده، بقیه تصادفی — چند کرسی از ۳۶ جابه‌جا می‌شود)");
console.log("   k     رای اولویتی (STV)     روکش اکثریتی");
for (const k of [3, 5, 8, 12, 18]) {
  let dS = 0, dP = 0, n = 0;
  for (const s of SEEDS) {
    const e = generateElectorate(cfg(s));
    const baseS = new Set<number>(runStv(e.ballots, e).elected);
    const baseP = new Set(plurality(e.ballots, SEATS));
    for (let t = 0; t < 3; t++) {
      const alt = scrambleTail(e.ballots, k, new Rng(7000 + 13 * s + t));
      dS += SEATS - [...new Set<number>(runStv(alt, e).elected)].filter((c) => baseS.has(c)).length;
      dP += SEATS - plurality(alt, SEATS).filter((c) => baseP.has(c)).length;
      n++;
    }
  }
  console.log(`  ${String(k).padStart(3)}  ${(dS / n).toFixed(1).padStart(16)} کرسی  ${(dP / n).toFixed(1).padStart(14)} کرسی`);
}
