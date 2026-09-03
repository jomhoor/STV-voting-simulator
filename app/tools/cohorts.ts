/**
 * The seats and the field are fixed: 114 voters, 73 candidates, 36 seats. The
 * only thing left to change is whether it is counted as one contest or three.
 *
 * Three ways to cut it, which are not variations on one idea but three
 * different electoral systems:
 *
 *   A. Split the CANDIDATES into three cohorts of ~24, each electing 12, and
 *      let the whole body vote in all three. Quota becomes 114/13 = 8.77.
 *   B. Split the BODY as well — three districts of 38 voters and ~24
 *      candidates, 12 seats each. Quota becomes 38/13 = 2.92.
 *   C. As A, but each bloc concentrates its candidates in one cohort instead of
 *      spreading them.
 *
 * A raises the quota nearly threefold; B leaves it where it is. Everything that
 * follows is a consequence of that one difference.
 */
import { generateElectorate } from "../src/sim/generate";
import type { GroupSpec, SimConfig } from "../src/sim/generate";
import { stv } from "../src/stv/stv";
import { Rng } from "../src/stv/rng";
import type { Ballots } from "../src/stv/types";

const VOTERS = 114, SEATS = 36, COHORTS = 3, SEATS_EACH = SEATS / COHORTS;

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

/** Keep only `cols` candidates and `rows` voters, closing the ranks up. */
function restrict(b: Ballots, cols: number[], rows?: number[]): Ballots {
  const src = rows ? rows.map((i) => b[i]) : b;
  return src.map((row) => {
    const order = cols.map((j, k) => [row[j], k] as const)
      .filter(([r]) => r > 0).sort((a, c) => a[0] - c[0]);
    const out = new Array(cols.length).fill(0);
    order.forEach(([, k], p) => (out[k] = p + 1));
    return out;
  });
}
const runOn = (b: Ballots, names: string[], nseats: number) =>
  stv(b, names, { nseats, ties: "f", seed: 1234 }) as any;

const acc = () => Object.fromEntries(SPEC.map(([id]) => [id, 0])) as Record<string, number>;
const add = (a: any, b: any) => { for (const k in b) a[k] += b[k]; };
const HEAD = " ".repeat(26) + SPEC.map(([id]) => id.padStart(6)).join("");
const show = (l: string, a: any, n: number) =>
  console.log(l.padEnd(26) + SPEC.map(([id]) => (a[id] / n).toFixed(1).padStart(6)).join(""));

/** Spread a group's candidates round-robin across cohorts, or heap them in one. */
function cohortsOf(e: any, seed: number, concentrate: boolean): number[][] {
  const out: number[][] = [[], [], []];
  const rng = new Rng(seed * 7919);
  SPEC.forEach((_, gi) => {
    const mem = (e.groups[gi].members as number[]).slice();
    for (let i = mem.length - 1; i > 0; i--) {
      const j = Math.floor(rng.next() * (i + 1)); [mem[i], mem[j]] = [mem[j], mem[i]];
    }
    const home = Math.floor(rng.next() * COHORTS);
    mem.forEach((c, k) => out[concentrate ? home : (home + k) % COHORTS].push(c));
  });
  // Even the cohorts out so each really elects 12 of ~24.
  for (let pass = 0; pass < 40; pass++) {
    out.sort((a, b) => b.length - a.length);
    if (out[0].length - out[2].length <= 1) break;
    out[2].push(out[0].pop()!);
  }
  return out;
}

const SEEDS = Array.from({ length: 30 }, (_, i) => i + 1);
const zeroes = () => Object.fromEntries(["m1", "m2", "m3", "m4", "ind"].map((k) => [k, 0])) as Record<string, number>;
const rep = (z: Record<string, number>) => "  بی‌کرسی: " + Object.entries(z).map(([k, v]) => `${k} ${v}/30`).join("، ");

console.log(`${VOTERS} رای‌دهنده، ${CANDS} نامزد، ${SEATS} کرسی — یک حوزه در برابر سه گروه`);
console.log(`سهمیه در حوزه‌ی واحد: ${(VOTERS / (SEATS + 1)).toFixed(2)}`);
console.log(`سهمیه در طرح الف (همه در هر سه رای می‌دهند): ${(VOTERS / (SEATS_EACH + 1)).toFixed(2)}`);
console.log(`سهمیه در طرح ب (بدنه هم تقسیم می‌شود): ${(VOTERS / COHORTS / (SEATS_EACH + 1)).toFixed(2)}\n`);

console.log(HEAD);
const results: [string, Record<string, number>, Record<string, number>][] = [];
for (const design of ["one", "A", "C", "B"] as const) {
  const a = acc(), z = zeroes();
  for (const s of SEEDS) {
    const e = generateElectorate(cfg(s));
    const seatsOf = acc();
    if (design === "one") {
      for (const c of runOn(e.ballots, e.candidates, SEATS).elected) seatsOf[SPEC[e.candidateGroup[c]][0]]++;
    } else {
      const coh = cohortsOf(e, s, design === "C");
      // Design B also splits the body; voters are dealt out at random.
      const rng = new Rng(s * 104729);
      const perm = e.ballots.map((_: any, i: number) => i);
      for (let i = perm.length - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
      coh.forEach((cols, ci) => {
        const rows = design === "B"
          ? perm.filter((_: number, k: number) => k % COHORTS === ci) : undefined;
        const b = restrict(e.ballots, cols, rows);
        const names = cols.map((j: number) => e.candidates[j]);
        for (const c of runOn(b, names, SEATS_EACH).elected) seatsOf[SPEC[e.candidateGroup[cols[c]]][0]]++;
      });
    }
    add(a, seatsOf);
    for (const k of Object.keys(z)) if (seatsOf[k] === 0) z[k]++;
  }
  const label = { one: "حوزه‌ی واحد ۳۶ کرسی", A: "الف: ۳ گروه، رای همگانی",
    C: "پ: ۳ گروه، بلوک‌ها متمرکز", B: "ب: ۳ حوزه، بدنه هم تقسیم" }[design];
  results.push([label, a, z]);
  show("  " + label, a, SEEDS.length);
  console.log(rep(z));
}

/**
 * Why does raising the quota threefold change so little?
 *
 * Because in a contest of 24 candidates for 12 seats — the same one-in-two odds
 * as 73 for 36 — most seats are not won at all. They are what is left when the
 * field has been eliminated down to the number of places. A quota only bites on
 * the seats somebody actually reaches it for.
 */
console.log("\nچند کرسی واقعن با رسیدن به سهمیه پر می‌شود، و چند کرسی با ته کشیدن میدان؟");
for (const design of ["one", "A", "B"] as const) {
  let atQuota = 0, total = 0, qStart = 0, qEnd = 0, nq = 0;
  for (const s of SEEDS) {
    const e = generateElectorate(cfg(s));
    const contests: [Ballots, string[], number][] = [];
    if (design === "one") contests.push([e.ballots, e.candidates, SEATS]);
    else {
      const coh = cohortsOf(e, s, false);
      const rng = new Rng(s * 104729);
      const perm = e.ballots.map((_: any, i: number) => i);
      for (let i = perm.length - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
      coh.forEach((cols, ci) => {
        const rows = design === "B" ? perm.filter((_: number, k: number) => k % COHORTS === ci) : undefined;
        contests.push([restrict(e.ballots, cols, rows), cols.map((j: number) => e.candidates[j]), SEATS_EACH]);
      });
    }
    for (const [b, names, ns] of contests) {
      const r = runOn(b, names, ns);
      const seatRows = r.counts.filter((c: any) => c.elected !== null);
      total += seatRows.length;
      atQuota += seatRows.filter((c: any) => c.quota >= r.quotaAtStart * 0.9).length;
      qStart += r.quotaAtStart; qEnd += seatRows[seatRows.length - 1].quota; nq++;
    }
  }
  const label = { one: "حوزه‌ی واحد", A: "طرح الف", B: "طرح ب" }[design];
  console.log(`  ${label.padEnd(14)} سهمیه‌ی آغاز ${(qStart / nq).toFixed(2)} — سهمیه هنگام آخرین کرسی ${(qEnd / nq).toFixed(2)} — ${(100 * atQuota / total).toFixed(0)}% کرسی‌ها پیش از افت سهمیه`);
}

/**
 * The cost nobody costs: the draw itself.
 *
 * Splitting introduces a second lottery on top of the ballots. The same 114
 * people, voting the same way, elect a different assembly depending on which
 * cohort each candidate was dealt into. Here the electorate is held fixed and
 * only the draw changes.
 */
console.log("\nقرعه‌ی خود تقسیم‌بندی چقدر نتیجه را جابه‌جا می‌کند؟ (بدنه ثابت، فقط قرعه عوض می‌شود)");
for (const design of ["A", "B", "C"] as const) {
  let diff = 0, n = 0, vsOne = 0;
  for (const s of SEEDS) {
    const e = generateElectorate(cfg(s));
    const single = new Set<number>(runOn(e.ballots, e.candidates, SEATS).elected);
    const draws: Set<number>[] = [];
    for (let d = 0; d < 5; d++) {
      const coh = cohortsOf(e, s * 100 + d, design === "C");
      const rng = new Rng((s * 100 + d) * 104729);
      const perm = e.ballots.map((_: any, i: number) => i);
      for (let i = perm.length - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
      const won = new Set<number>();
      coh.forEach((cols, ci) => {
        const rows = design === "B" ? perm.filter((_: number, k: number) => k % COHORTS === ci) : undefined;
        const r = runOn(restrict(e.ballots, cols, rows), cols.map((j: number) => e.candidates[j]), SEATS_EACH);
        for (const c of r.elected) won.add(cols[c]);
      });
      draws.push(won);
      vsOne += SEATS - [...won].filter((c) => single.has(c)).length;
    }
    for (let i = 0; i < draws.length; i++) for (let j = i + 1; j < draws.length; j++) {
      diff += SEATS - [...draws[i]].filter((c) => draws[j].has(c)).length; n++;
    }
  }
  const label = { A: "طرح الف", B: "طرح ب  ", C: "طرح پ  " }[design];
  console.log(`  ${label}  میان دو قرعه‌ی متفاوت: ${(diff / n).toFixed(1)} کرسی از ۳۶ فرق می‌کند` +
    ` — نسبت به حوزه‌ی واحد: ${(vsOne / (SEEDS.length * 5)).toFixed(1)} کرسی`);
}
