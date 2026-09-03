/**
 * The same body, but the blocs are rivals rather than partners.
 *
 * Four party caucuses of five, a women's bloc of thirteen, four small
 * minorities of two or three, ten independents and an unorganised remainder,
 * filling 36 seats out of 73 candidates with 114 voters and no reserved seats.
 * Everybody stands where they can, everybody votes for themselves first, then
 * for their own bloc in the bloc's agreed order, and only then for anyone else
 * — reluctantly, because the other blocs are the opposition.
 *
 * The question is not who wins. It is what the *length* of the list a bloc
 * circulates does to the people who are not on it.
 */
import { generateElectorate } from "../src/sim/generate";
import type { GroupSpec, SimConfig } from "../src/sim/generate";
import { stv } from "../src/stv/stv";
import type { Ballots } from "../src/stv/types";

const VOTERS = 114, SEATS = 36;

//                id     label            cands voters loyalty  kind
const SPEC: [string, string, number, number, number, string][] = [
  ["p1", "حزب ۱", 5, 8, 0.9, "bloc"],
  ["p2", "حزب ۲", 5, 8, 0.9, "bloc"],
  ["p3", "حزب ۳", 5, 8, 0.9, "bloc"],
  ["p4", "حزب ۴", 5, 8, 0.9, "bloc"],
  ["w", "بلوک زنان", 13, 24, 0.9, "bloc"],
  ["m1", "اقلیت الف", 3, 5, 0.9, "min"],
  ["m2", "اقلیت ب", 3, 5, 0.9, "min"],
  ["m3", "اقلیت پ", 2, 4, 0.9, "min"],
  ["m4", "اقلیت ت", 2, 4, 0.9, "min"],
  ["ind", "مستقل‌ها", 10, 20, 0.0, "free"],
  ["rest", "بی‌تشکل", 20, 20, 0.0, "free"],
];
const CANDS = SPEC.reduce((s, r) => s + r[2], 0);
const G = SPEC.length;
const kind = (i: number) => SPEC[i][5];

// Rivalry, stated as who will not rank whom. Organised blocs push each other
// down the ballot; nobody is hostile to an independent, they are simply not a
// threat. Independents have no bloc feeling at all, in either direction.
const affinity: number[][] = Array.from({ length: G }, (_, g) =>
  Array.from({ length: G }, (_, h) => {
    if (g === h) return 1;
    if (kind(g) === "free" || kind(h) === "free") return 0;
    if (kind(g) === "bloc" && kind(h) === "bloc") return -0.6;
    return -0.3;
  })
);

const groups: GroupSpec[] = SPEC.map(([id, name, c, v, loy]) => ({
  id, name, code: id.toUpperCase() + "_", candidates: c, minSeats: 0,
  voterShare: v / VOTERS, loyalty: loy, slate: loy > 0 ? 0.9 : 0, prominent: 1,
}));

const cfg = (seed: number): SimConfig => ({
  voters: VOTERS, seats: SEATS, groups, blocLoyalty: 0.3, affinity,
  qualitySpread: 0.5, rankingDepth: CANDS, candidatesVote: true, seed,
});

const SEEDS = Array.from({ length: 30 }, (_, i) => i + 1);
const run = (b: Ballots, e: any) =>
  stv(b, e.candidates, { nseats: SEATS, ties: "f", groups: e.groups, seed: 1234 }) as any;
function blockVote(b: Ballots): number[] {
  const t = new Array(CANDS).fill(0);
  for (const row of b) row.forEach((r, j) => { if (r >= 1 && r <= SEATS) t[j]++; });
  return t.map((v, j) => [v, j] as const).sort((a, c) => c[0] - a[0] || a[1] - c[1])
    .slice(0, SEATS).map(([, j]) => j);
}
const acc = () => Object.fromEntries(SPEC.map(([id]) => [id, 0])) as Record<string, number>;
const byGroup = (e: any, won: number[]) => {
  const s = acc(); for (const c of won) s[SPEC[e.candidateGroup[c]][0]]++; return s;
};
const add = (a: any, b: any) => { for (const k in b) a[k] += b[k]; };
const HEAD = " ".repeat(20) + SPEC.map(([id]) => id.padStart(6)).join("");
const show = (l: string, a: any, n: number) =>
  console.log(l.padEnd(20) + SPEC.map(([id]) => (a[id] / n).toFixed(1).padStart(6)).join(""));

/**
 * Each organised bloc circulates a list `len` names long: its own candidates in
 * its agreed order first, then — because the list has to reach `len` somehow —
 * whoever its voters least object to. Independents circulate nothing.
 * `len = own size` is the bullet vote: rank your own people, stop.
 */
function withLists(e: any, ballots: Ballots, len: number | "own"): Ballots {
  return ballots.map((row, i) => {
    const gi = e.voterGroup[i];
    if (kind(gi) === "free") return row;                       // no list to follow
    const mine = e.groups[gi].members as number[];
    const ordered = row.map((r, j) => [r, j] as const).filter(([r]) => r > 0)
      .sort((a, b) => a[0] - b[0]).map(([, j]) => j);
    const own = ordered.filter((j) => mine.includes(j));
    const others = ordered.filter((j) => !mine.includes(j));
    const L = len === "own" ? own.length : Math.min(len, CANDS);
    const seq = own.concat(others).slice(0, Math.max(own.length, L));
    const out = new Array(CANDS).fill(0);
    seq.forEach((j, k) => (out[j] = k + 1));
    return out;
  });
}

console.log(`${VOTERS} رای‌دهنده، ${CANDS} نامزد، ${SEATS} کرسی، بدون کرسی محفوظ، ۳۰ انتخابات.`);
{
  const e = generateElectorate(cfg(1));
  console.log(`سهمیه دروپ: ${run(e.ballots, e).quotaAtStart.toFixed(2)} رای\n`);
}
console.log("استحقاق حسابی هر بلوک (رای‌دهندگان تقسیم بر سهمیه):");
for (const [, name, c, v] of SPEC)
  console.log(`  ${name.padEnd(12)} ${String(v).padStart(3)} رای = ${(v / 3.082).toFixed(1).padStart(4)} سهمیه، کف ${Math.floor(v / 3.082)} کرسی (${c} نامزد)`);

console.log("\nالف. بلوک‌های رقیب، بدون لیست تحمیلی — کرسی‌های کسب‌شده");
console.log(HEAD);
{
  const a = acc(), b = acc();
  for (const s of SEEDS) {
    const e = generateElectorate(cfg(s));
    add(a, byGroup(e, run(e.ballots, e).elected));
    add(b, byGroup(e, blockVote(e.ballots)));
  }
  show("  STV", a, SEEDS.length);
  show("  اکثریتی", b, SEEDS.length);
}

console.log("\nب. طول لیستی که هر بلوک می‌چرخاند (STV)");
console.log(HEAD);
for (const len of ["own", 5, 13, 20, 36, 50, CANDS] as (number | "own")[]) {
  const a = acc(); let exh = 0;
  for (const s of SEEDS) {
    const e = generateElectorate(cfg(s));
    const r = run(withLists(e, e.ballots, len), e);
    add(a, byGroup(e, r.elected));
    exh += r.rankEffect.neverUsed / r.rankEffect.total;
  }
  show(`  ${len === "own" ? "فقط خودی" : len} `, a, SEEDS.length);
  console.log(" ".repeat(20) + `   وزن هدررفته: ${(100 * exh / SEEDS.length).toFixed(1)}%`);
}

console.log("\nپ. همان، اما اکثریتی");
console.log(HEAD);
for (const len of ["own", 13, 36, CANDS] as (number | "own")[]) {
  const a = acc();
  for (const s of SEEDS) {
    const e = generateElectorate(cfg(s));
    add(a, byGroup(e, blockVote(withLists(e, e.ballots, len))));
  }
  show(`  ${len === "own" ? "فقط خودی" : len} `, a, SEEDS.length);
}

console.log("\nت. اقلیت‌ها و مستقل‌ها: در چند انتخابات از ۳۰ حتا یک کرسی نگرفتند؟ (STV)");
console.log(" ".repeat(20) + ["m1", "m2", "m3", "m4", "ind"].map((x) => x.padStart(8)).join(""));
for (const len of ["own", 13, 36, CANDS] as (number | "own")[]) {
  const z = acc();
  for (const s of SEEDS) {
    const e = generateElectorate(cfg(s));
    const g = byGroup(e, run(withLists(e, e.ballots, len), e).elected);
    for (const k of ["m1", "m2", "m3", "m4", "ind"]) if (g[k] === 0) z[k]++;
  }
  console.log(`  ${(len === "own" ? "فقط خودی" : String(len))} `.padEnd(20) +
    ["m1", "m2", "m3", "m4", "ind"].map((k) => `${z[k]}/30`.padStart(8)).join(""));
}

/**
 * The regime that matters, and the one the first scenario quietly assumed away.
 *
 * A minority of three that has five voters behind it is over the quota and
 * cannot be stopped. A minority of three whose only reliable votes are its own
 * three members is *under* the quota — 3 votes against a quota of 3.08 — and
 * gets in only if somebody else's surplus reaches it. That is a different
 * election, and it is the one where the length of the circulated list decides
 * who sits, because the list is what says where a surplus goes.
 */
const groupsNoBase: GroupSpec[] = SPEC.map(([id, name, c, v, loy], i) => ({
  id, name, code: id.toUpperCase() + "_", candidates: c, minSeats: 0,
  // The organised blocs keep their outside supporters; the minorities and the
  // independents have none, and stand on their own members' votes alone.
  voterShare: kind(i) === "bloc" ? (v + 12) / VOTERS : 0,
  loyalty: loy, slate: loy > 0 ? 0.9 : 0, prominent: 1,
}));
const cfgNB = (seed: number): SimConfig => ({
  voters: VOTERS, seats: SEATS, groups: groupsNoBase, blocLoyalty: 0.3, affinity,
  qualitySpread: 0.5, rankingDepth: CANDS, candidatesVote: true, seed,
});

console.log("\nث. همان بدنه، اما اقلیت‌ها و مستقل‌ها هیچ رای بیرونی ندارند");
console.log("   (اقلیت سه‌نفره = ۳ رای در برابر سهمیه ۳٫۰۸ — یک رای کم)");
console.log(HEAD);
for (const len of ["own", 5, 13, 20, 36, 50, CANDS] as (number | "own")[]) {
  const a = acc(); const z = acc(); let exh = 0;
  for (const s of SEEDS) {
    const e = generateElectorate(cfgNB(s));
    const r = run(withLists(e, e.ballots, len), e);
    const g = byGroup(e, r.elected);
    add(a, g); exh += r.rankEffect.neverUsed / r.rankEffect.total;
    for (const k of ["m1", "m2", "m3", "m4", "ind"]) if (g[k] === 0) z[k]++;
  }
  show(`  ${len === "own" ? "فقط خودی" : len} `, a, SEEDS.length);
  console.log(" ".repeat(20) + `   هدررفت ${(100 * exh / SEEDS.length).toFixed(1)}% — ` +
    "بی‌کرسی: " + ["m1", "m2", "m3", "m4", "ind"].map((k) => `${k} ${z[k]}/30`).join("، "));
}

console.log("\nج. همان بدنه بدون رای بیرونی، اما شمارش اکثریتی");
console.log(HEAD);
for (const len of ["own", 13, 36] as (number | "own")[]) {
  const a = acc(); const z = acc();
  for (const s of SEEDS) {
    const e = generateElectorate(cfgNB(s));
    const g = byGroup(e, blockVote(withLists(e, e.ballots, len)));
    add(a, g);
    for (const k of ["m1", "m2", "m3", "m4", "ind"]) if (g[k] === 0) z[k]++;
  }
  show(`  ${len === "own" ? "فقط خودی" : len} `, a, SEEDS.length);
  console.log(" ".repeat(20) + "   بی‌کرسی: " + ["m1", "m2", "m3", "m4", "ind"].map((k) => `${k} ${z[k]}/30`).join("، "));
}

/**
 * Why would a minority of two or three actually fail?
 *
 * Not arithmetic: with 36 seats among 73 candidates, half the field wins, and
 * two members who put each other first are already above the average candidate.
 * A minority fails when it is a minority in name only — people who share a
 * category but not a ballot. Here their loyalty is turned off: they are counted
 * as a group, but each of them votes as an individual.
 */
const noCohesion: GroupSpec[] = groupsNoBase.map((g, i) =>
  kind(i) === "min" ? { ...g, loyalty: 0, slate: 0 } : g);
const cfgNC = (seed: number): SimConfig => ({
  voters: VOTERS, seats: SEATS, groups: noCohesion, blocLoyalty: 0.3, affinity,
  qualitySpread: 0.5, rankingDepth: CANDS, candidatesVote: true, seed,
});
console.log("\nچ. اقلیت‌هایی که فقط اسمن اقلیت‌اند: اعضا به یکدیگر رای اول نمی‌دهند");
console.log(HEAD);
for (const [label, mk] of [["STV", (b: Ballots, e: any) => run(b, e).elected],
                           ["اکثریتی", (b: Ballots) => blockVote(b)]] as const) {
  const a = acc(); const z = acc();
  for (const s of SEEDS) {
    const e = generateElectorate(cfgNC(s));
    const g = byGroup(e, mk(withLists(e, e.ballots, 36), e));
    add(a, g);
    for (const k of ["m1", "m2", "m3", "m4", "ind"]) if (g[k] === 0) z[k]++;
  }
  show(`  ${label} `, a, SEEDS.length);
  console.log(" ".repeat(20) + "   بی‌کرسی: " + ["m1", "m2", "m3", "m4", "ind"].map((k) => `${k} ${z[k]}/30`).join("، "));
}
