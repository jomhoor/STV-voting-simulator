/**
 * How to recognise an under-represented group from the ballots themselves.
 *
 * Three different things get called "a minority that lost", and they have
 * different signatures and different remedies:
 *
 *   A. below quota  — too few members to seat anyone unaided, however they vote
 *   B. group-less   — enough members to seat someone, but no list and no
 *                     discipline, so their own votes scatter
 *   C. independents — no group at all; widely acceptable, nobody's first choice
 *
 * The question this file answers: do simple, computable indices separate them,
 * so a commission with the ballots can tell which is which instead of guessing?
 */
import { generateElectorate } from "../src/sim/generate";
import type { GroupSpec, SimConfig } from "../src/sim/generate";
import { stv } from "../src/stv/stv";

const VOTERS = 114, SEATS = 36, QUOTA = VOTERS / (SEATS + 1);
//              id    label            cands members  kind
const BASE: [string, string, number, number, string][] = [
  ["p1", "حزب ۱ (سازمان‌یافته)", 5, 10, "bloc"],
  ["p2", "حزب ۲ (سازمان‌یافته)", 5, 10, "bloc"],
  ["w", "بلوک زنان (سازمان‌یافته)", 13, 24, "bloc"],
  ["gA", "بی‌تشکل ۸ نفره", 4, 8, "latent"],
  ["gB", "بی‌تشکل ۶ نفره", 3, 6, "latent"],
  ["sq", "زیرسهمیه ۲ نفره", 2, 2, "latent"],
  ["ind", "مستقل‌ها", 10, 18, "free"],
  ["rest", "بی‌تشکل عمومی", 31, 36, "free"],
];
const CANDS = BASE.reduce((s, r) => s + r[2], 0);
const G = BASE.length, kind = (i: number) => BASE[i][4];
const affinity = Array.from({ length: G }, (_, g) => Array.from({ length: G }, (_, h) =>
  g === h ? 1 : (kind(g) === "bloc" && kind(h) === "bloc" ? -0.6 : 0)));
const groups: GroupSpec[] = BASE.map(([id, name, c, v], i) => ({
  id, name, code: id.toUpperCase() + "_", candidates: c, minSeats: 0,
  voterShare: Math.max(0, v - c) / VOTERS,
  loyalty: kind(i) === "bloc" ? 0.9 : 0, slate: kind(i) === "bloc" ? 0.9 : 0,
  prominent: kind(i) === "latent" ? 0 : Math.max(1, Math.round(c * 0.2)),
}));
const cfg = (seed: number): SimConfig => ({
  voters: VOTERS, seats: SEATS, groups, blocLoyalty: 0.3, affinity,
  qualitySpread: 0.5, rankingDepth: CANDS, candidatesVote: true, seed,
});
const SEEDS = Array.from({ length: 50 }, (_, i) => i + 1);

const stat: Record<string, { coh: number; conc: number; ratio: number; seats: number; zero: number; n: number }> = {};
for (const [id] of BASE) stat[id] = { coh: 0, conc: 0, ratio: 0, seats: 0, zero: 0, n: 0 };

for (const s of SEEDS) {
  const e = generateElectorate(cfg(s));
  const M = e.candidates.length;
  const r = stv(e.ballots, e.candidates, { nseats: SEATS, ties: "f", groups: e.groups, seed: 1234 }) as any;
  const won = r.elected as number[];

  BASE.forEach(([id], gi) => {
    const mine = e.groups[gi].members as number[];
    const mineSet = new Set(mine);

    // (1) Cohesion: of this group's members who are NOT candidates, what share
    // put one of their own group first? Candidates are excluded because every
    // candidate ranks themselves first by construction, which tells us nothing.
    let mem = 0, memOwnFirst = 0;
    e.voterGroup.forEach((vg: number, vi: number) => {
      if (vg !== gi || vi < M) return;
      mem++;
      const first = e.ballots[vi].findIndex((x: number) => x === 1);
      if (first >= 0 && mineSet.has(first)) memOwnFirst++;
    });

    // (2) Concentration: do the group's first preferences pile onto one or two
    // of its own, or spread across all of them? Effective number of candidates
    // (inverse Herfindahl) over the group's own first preferences, normalised.
    const fp = new Array(mine.length).fill(0);
    e.ballots.forEach((row: number[]) => {
      const first = row.findIndex((x) => x === 1);
      const k = mine.indexOf(first);
      if (k >= 0) fp[k]++;
    });
    const tot = fp.reduce((a, b) => a + b, 0);
    const eff = tot ? 1 / fp.reduce((a, b) => a + (b / tot) ** 2, 0) : 0;

    // (3) Breadth-to-lead ratio: how often the group's candidates appear high on
    // somebody's ballot versus how often anyone leads with them.
    let mentions = 0, firsts = 0;
    e.ballots.forEach((row: number[]) => {
      for (const c of mine) {
        if (row[c] >= 1 && row[c] <= SEATS) mentions++;
        if (row[c] === 1) firsts++;
      }
    });

    const st = stat[id];
    st.coh += mem ? memOwnFirst / mem : 0;
    st.conc += eff;
    st.ratio += firsts ? mentions / firsts : 0;
    const w = won.filter((c) => mineSet.has(c)).length;
    st.seats += w; if (w === 0) st.zero++;
    st.n++;
  });
}

console.log(`${VOTERS} رای‌دهنده، ${CANDS} نامزد، ${SEATS} کرسی، سهمیه ${QUOTA.toFixed(2)}، ۵۰ انتخابات.\n`);
console.log("شاخص‌های تشخیصی، از روی خود برگه‌ها:");
console.log("گروه                        اعضا  سهمیه  هم‌رایی  پراکندگی  حضور/صدر  کرسی  بی‌کرسی");
for (const [id, label, c, v] of BASE) {
  const st = stat[id], n = st.n;
  console.log(
    `${label.padEnd(26)}${String(v).padStart(5)}${(v / QUOTA).toFixed(1).padStart(7)}` +
    `${(100 * st.coh / n).toFixed(0).padStart(8)}٪${(st.conc / n).toFixed(1).padStart(10)}` +
    `${(st.ratio / n).toFixed(1).padStart(10)}${(st.seats / n).toFixed(1).padStart(7)}` +
    `${`${st.zero}/${n}`.padStart(9)}`
  );
}
console.log("\nهم‌رایی = چند درصد اعضای غیرنامزد، یک همگروهی را اول نوشته‌اند.");
console.log("پراکندگی = شمار موثر نامزدهایی که رای‌های اول گروه میانشان پخش شده.");
console.log("حضور/صدر = نسبت «در ۳۶ نام آمده» به «اول نوشته شده» برای نامزدهای گروه.");
