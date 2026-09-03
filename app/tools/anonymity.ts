/**
 * Two questions about anonymity, both answerable with numbers.
 *
 * 1. If every candidate was told to rank themselves first, how many ballots
 *    identify their own author? A ballot whose first preference is X, where X
 *    received exactly one first preference, can only be X's. That exposes not a
 *    single mark but X's entire ordering — everyone they ranked and in what
 *    order — to whoever holds the ballots.
 *
 * 2. Can the cohesion index be recovered WITHOUT any of that? There is a route
 *    that touches no ballot: if a group's candidates all self-vote, then the
 *    first preferences its candidates received, minus its own candidate count,
 *    is an upper bound on how many of its non-candidate members led with one of
 *    their own. Both inputs — per-candidate first-preference totals and the
 *    membership register — are aggregates that already exist.
 */
import { generateElectorate } from "../src/sim/generate";
import type { GroupSpec, SimConfig } from "../src/sim/generate";

const VOTERS = 114, SEATS = 36, QUOTA = VOTERS / (SEATS + 1);
const BASE: [string, string, number, number, string][] = [
  ["p1", "حزب ۱", 5, 10, "bloc"], ["p2", "حزب ۲", 5, 10, "bloc"],
  ["w", "بلوک زنان", 13, 24, "bloc"],
  ["gA", "بی‌تشکل ۸ نفره", 4, 8, "latent"],
  ["gB", "بی‌تشکل ۶ نفره", 3, 6, "latent"],
  ["sq", "زیرسهمیه ۲ نفره", 2, 2, "latent"],
  ["ind", "مستقل‌ها", 10, 18, "free"], ["rest", "بی‌تشکل عمومی", 32, 36, "free"],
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

console.log(`${VOTERS} رای‌دهنده (${CANDS} نامزد + ${VOTERS - CANDS} غیرنامزد)، سهمیه ${QUOTA.toFixed(2)}، ۶۰ انتخابات.\n`);

console.log("۱. رای به خود، چند برگه را قابل شناسایی می‌کند؟");
{
  const bucket: Record<string, number> = { "1": 0, "2": 0, "3": 0, "4+": 0 };
  let cands = 0;
  for (const s of SEEDS) {
    const e = generateElectorate(cfg(s));
    const M = e.candidates.length;
    const fp = new Array(M).fill(0);
    e.ballots.forEach((row: number[]) => { const f = row.findIndex((x) => x === 1); if (f >= 0) fp[f]++; });
    for (let c = 0; c < M; c++) {
      cands++;
      const k = fp[c];
      bucket[k <= 1 ? "1" : k === 2 ? "2" : k === 3 ? "3" : "4+"]++;
    }
  }
  const pct = (n: number) => `${(100 * n / cands).toFixed(0)}٪`;
  console.log(`  نامزدهایی که فقط ۱ رای اول گرفتند → برگه‌شان قطعن شناسایی می‌شود: ${pct(bucket["1"])}`);
  console.log(`  با ۲ رای اول → برگه‌شان یکی از دو تا است:                          ${pct(bucket["2"])}`);
  console.log(`  با ۳ رای اول → یکی از سه تا:                                       ${pct(bucket["3"])}`);
  console.log(`  با ۴ رای اول یا بیش‌تر:                                            ${pct(bucket["4+"])}`);
  console.log(`  یعنی برای ${pct(bucket["1"] + bucket["2"])} نامزدها، کل فهرست ترجیح‌هایشان با اطمینان ≥۵۰٪ بازسازی‌پذیر است.`);
}

console.log("\n۲. آیا هم‌رایی را می‌شود بدون دست زدن به برگه‌ها برآورد کرد؟");
console.log("   (کران بالا از روی دو عدد جمعی: رای اول هر نامزد، و دفتر عضویت)");
console.log("گروه                     اعضا  نامزد   هم‌رایی واقعی   کران بالای جمعی");
{
  const trueC: Record<string, number> = {}, bound: Record<string, number> = {};
  for (const [id] of BASE) { trueC[id] = 0; bound[id] = 0; }
  for (const s of SEEDS) {
    const e = generateElectorate(cfg(s));
    const M = e.candidates.length;
    const fp = new Array(M).fill(0);
    e.ballots.forEach((row: number[]) => { const f = row.findIndex((x) => x === 1); if (f >= 0) fp[f]++; });
    BASE.forEach(([id, , c, v], gi) => {
      const mine = e.groups[gi].members as number[];
      const mineSet = new Set(mine);
      // Truth, computable only with the ballot-to-voter link.
      let mem = 0, own = 0;
      e.voterGroup.forEach((vg: number, vi: number) => {
        if (vg !== gi || vi < M) return;
        mem++;
        const f = e.ballots[vi].findIndex((x: number) => x === 1);
        if (f >= 0 && mineSet.has(f)) own++;
      });
      trueC[id] += mem ? own / mem : 0;
      // The aggregate bound: first preferences to the group's candidates, less
      // the self-votes, over the group's non-candidate members. Never below 0,
      // never above 1, and an upper bound because outsiders count in too.
      const F = mine.reduce((a, j) => a + fp[j], 0);
      const nonCand = Math.max(1, v - c);
      bound[id] += Math.min(1, Math.max(0, (F - c) / nonCand));
    });
  }
  for (const [id, label, c, v] of BASE) {
    console.log(`${label.padEnd(24)}${String(v).padStart(4)}${String(c).padStart(7)}` +
      `${(100 * trueC[id] / SEEDS.length).toFixed(0).padStart(14)}٪${(100 * bound[id] / SEEDS.length).toFixed(0).padStart(17)}٪`);
  }
}
