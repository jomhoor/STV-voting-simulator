/**
 * What did "rank yourself first" do?
 *
 * The commission advised the electorate to put themselves at the top of their
 * own ballot. With 74 candidates among 114 voters and a quota of 3.08, that
 * advice is not neutral: a self-vote is a third of a quota that costs nothing,
 * but it also guarantees that first preferences are spread as thinly as
 * possible — one per candidate — which is precisely the condition an
 * unorganised group cannot survive.
 *
 * An organised bloc absorbs the advice: its members follow the slate from
 * position two onward and their votes still concentrate. An unorganised group
 * has nothing to fall back on, so the advice consumes the only first preference
 * it had. The question is how asymmetric that is.
 */
import { generateElectorate } from "../src/sim/generate";
import type { GroupSpec, SimConfig } from "../src/sim/generate";
import { stv } from "../src/stv/stv";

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

/** `selfFirst` is the advice. Group sizes are held identical either way. */
const cfg = (seed: number, selfFirst: boolean): SimConfig => ({
  voters: VOTERS, seats: SEATS,
  groups: BASE.map(([id, name, c, v], i): GroupSpec => ({
    id, name, code: id.toUpperCase() + "_", candidates: c, minSeats: 0,
    // With self-voting the candidates are already voters of their own group;
    // without it the whole membership is drawn from the shares instead.
    voterShare: (selfFirst ? Math.max(0, v - c) : v) / VOTERS,
    loyalty: kind(i) === "bloc" ? 0.9 : 0, slate: kind(i) === "bloc" ? 0.9 : 0,
    prominent: kind(i) === "latent" ? 0 : Math.max(1, Math.round(c * 0.2)),
  })),
  blocLoyalty: 0.3, affinity, qualitySpread: 0.5, rankingDepth: CANDS,
  candidatesVote: selfFirst, seed,
});
const SEEDS = Array.from({ length: 60 }, (_, i) => i + 1);

/**
 * The clean counterfactual: the SAME electorate, the same people voting, the
 * same preferences — only the self-vote removed. Each candidate's own name is
 * struck from their ballot and the ranks close up, so their genuine second
 * choice becomes their first. Nothing else moves.
 */
function withoutSelfVote(ballots: number[][], M: number): number[][] {
  return ballots.map((row, i) => {
    if (i >= M) return row;
    const out = row.slice();
    out[i] = 0;
    for (let j = 0; j < out.length; j++) if (out[j] > 1) out[j] -= 1;
    return out;
  });
}

console.log(`${VOTERS} رای‌دهنده، ${CANDS} نامزد، ${SEATS} کرسی، سهمیه ${QUOTA.toFixed(2)}، ۶۰ انتخابات.\n`);
console.log("آزمون تمیز: همان بدنه، همان ترجیح‌ها، فقط رای به خود حذف شده.");
console.log("گروه                     اعضا  استحقاق   با رای به خود   بدون آن   تفاوت   بی‌کرسی با/بدون");
{
  const R: Record<string, [number, number, number, number]> = {};
  for (const s of SEEDS) {
    const e = generateElectorate(cfg(s, true));
    const M = e.candidates.length;
    const runs = [e.ballots, withoutSelfVote(e.ballots, M)];
    runs.forEach((b, k) => {
      const won = (stv(b, e.candidates, { nseats: SEATS, ties: "f", groups: e.groups, seed: 1234 }) as any).elected as number[];
      BASE.forEach(([id], gi) => {
        const mem = new Set(e.groups[gi].members as number[]);
        const n = won.filter((c) => mem.has(c)).length;
        R[id] = R[id] ?? [0, 0, 0, 0];
        R[id][k] += n;
        if (n === 0) R[id][k + 2]++;
      });
    });
  }
  for (const [id, label, , v] of BASE) {
    const [a, b, za, zb] = R[id];
    const A = a / SEEDS.length, B = b / SEEDS.length;
    console.log(`${label.padEnd(24)}${String(v).padStart(4)}${(v / QUOTA).toFixed(1).padStart(9)}` +
      `${A.toFixed(2).padStart(15)}${B.toFixed(2).padStart(10)}` +
      `${((A - B >= 0 ? "+" : "") + (A - B).toFixed(2)).padStart(9)}${`${za}/${zb}`.padStart(14)}`);
  }
}

console.log("\nآزمون ناتمیز (برای مقایسه): بدنه‌ای که اصلن نامزدها در آن رای نمی‌دهند.");
console.log("گروه                     اعضا  استحقاق   با توصیه   بدون توصیه   تفاوت   بی‌کرسی با/بدون");
const res: Record<string, [number, number, number, number]> = {};
for (const selfFirst of [true, false]) {
  for (const s of SEEDS) {
    const e = generateElectorate(cfg(s, selfFirst));
    const won = (stv(e.ballots, e.candidates, { nseats: SEATS, ties: "f", groups: e.groups, seed: 1234 }) as any).elected as number[];
    BASE.forEach(([id], gi) => {
      const mem = new Set(e.groups[gi].members as number[]);
      const n = won.filter((c) => mem.has(c)).length;
      res[id] = res[id] ?? [0, 0, 0, 0];
      res[id][selfFirst ? 0 : 1] += n;
      if (n === 0) res[id][selfFirst ? 2 : 3]++;
    });
  }
}
for (const [id, label, , v] of BASE) {
  const [a, b, za, zb] = res[id];
  const A = a / SEEDS.length, B = b / SEEDS.length;
  console.log(`${label.padEnd(24)}${String(v).padStart(4)}${(v / QUOTA).toFixed(1).padStart(9)}` +
    `${A.toFixed(2).padStart(11)}${B.toFixed(2).padStart(13)}${(A - B >= 0 ? "+" : "") + (A - B).toFixed(2)}`.padStart(9) +
    `${`${za}/${zb}`.padStart(14)}`);
}
