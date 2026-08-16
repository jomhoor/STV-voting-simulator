/**
 * Scenario: 72 candidates elect 36 of themselves.
 *
 *   - 72 candidates, 36 seats
 *   - at least 30% of seats to women  -> ceil(0.30 * 36) = 11
 *   - Ordered tie-breaking
 *   - the candidates are the electorate: each ranks themselves first, then
 *     every other candidate
 *
 * Run with:  npx vite-node scenarios/self-voting-36.ts
 */
import { generateElectorate } from "../src/sim/generate";
import type { SimConfig } from "../src/sim/generate";
import { stv } from "../src/stv/stv";

const SEATS = 36;
const WOMEN_SHARE = 0.3;
const WOMEN_FLOOR = Math.ceil(WOMEN_SHARE * SEATS); // 11

// The candidate field is split evenly; the brief did not specify it.
const WOMEN_STANDING = 36;
const MEN_STANDING = 36;

const config: SimConfig = {
  voters: 0, // ignored: the candidates are the electorate
  seats: SEATS,
  selfVoting: true,
  groups: [
    {
      id: "women",
      name: "Women",
      code: "W",
      candidates: WOMEN_STANDING,
      minSeats: WOMEN_FLOOR,
      voterShare: 0,
    },
    {
      id: "men",
      name: "Men",
      code: "M",
      candidates: MEN_STANDING,
      minSeats: 0,
      voterShare: 0,
    },
  ],
  blocLoyalty: 0.6,
  qualitySpread: 0.5,
  rankingDepth: WOMEN_STANDING + MEN_STANDING, // rank everyone
  seed: 20260815,
};

const electorate = generateElectorate(config);
const result = stv(electorate.ballots, electorate.candidates, {
  nseats: SEATS,
  groups: electorate.groups,
  ties: "o", // Ordered tie-breaking
  seed: 1234,
});

const line = (s = "") => console.log(s);
const rule = (t: string) => {
  line();
  line(t);
  line("=".repeat(t.length));
};

rule("SETUP");
line(`Candidates      : ${electorate.candidates.length} (${WOMEN_STANDING} women, ${MEN_STANDING} men)`);
line(`Electorate      : ${electorate.ballots.length} (the candidates themselves)`);
line(`Seats           : ${SEATS}`);
line(`Women floor     : ${WOMEN_FLOOR} seats  (30% of ${SEATS} = ${(WOMEN_SHARE * SEATS).toFixed(1)}, rounded up)`);
line(`Tie-breaking    : Ordered, then a draw from seed 1234`);
line(`Ballots         : self ranked 1st, then all 71 others`);

rule("FIRST COUNT");
const c1 = result.counts[0];
const distinct = [...new Set(c1.votes.map((v) => v.toFixed(3)))];
line(`Quota           : ${c1.quota.toFixed(3)}`);
line(`Distinct totals : ${distinct.join(", ")}  (every candidate holds their own vote)`);
line(`Reached quota   : ${c1.votes.filter((v) => v >= c1.quota).length} candidates`);

rule("RESULT");
const women = electorate.groups[0].members;
const isWoman = (c: number) => women.includes(c);
const wonW = result.elected.filter(isWoman).length;
line(`Counts run      : ${result.counts.length}`);
line(`Elected         : ${result.elected.length}`);
line(`  women         : ${wonW}  (${((wonW / SEATS) * 100).toFixed(1)}% of seats)`);
line(`  men           : ${result.elected.length - wonW}`);
line(`Floor of ${WOMEN_FLOOR}     : ${wonW >= WOMEN_FLOOR ? "MET" : "VIOLATED"}${wonW > WOMEN_FLOOR ? ` — ${wonW - WOMEN_FLOOR} more than required, won on votes` : ""}`);

rule("DID THE QUOTA BIND?");
line(`Reserved-seat interventions: ${result.constraints.length}`);
for (const e of result.constraints.slice(0, 6)) {
  line(`  [count ${e.count}] ${e.message}`);
}
if (!result.constraints.length) {
  line("  None — the floor was met by the votes alone, so the count ran");
  line("  exactly as it would have with no reserved seats at all.");
}

rule("TIE-BREAKING");
line(`Ties broken     : ${result.ties.length}`);
const byRes: Record<string, number> = {};
for (const t of result.ties) byRes[t.resolution] = (byRes[t.resolution] ?? 0) + 1;
line(`  o  (Ordered decided) : ${byRes["o"] ?? 0}`);
line(`  os (draw decided)    : ${byRes["os"] ?? 0}`);
const biggest = result.ties.reduce((a, b) => (b.tied.length > a.tied.length ? b : a), result.ties[0]);
if (biggest) line(`Largest tie     : ${biggest.tied.length} candidates at count ${biggest.count}`);
line(`Candidates the Ordered method could not separate: ${result.orderedRanking.sampled.filter(Boolean).length}`);

rule("ELECTED, IN ORDER OF ELECTION");
result.elected.forEach((c, i) => {
  const at = result.counts.findIndex((r) => r.elected === c) + 1;
  line(
    `${String(i + 1).padStart(2)}. ${result.candidates[c].padEnd(4)} ${(isWoman(c) ? "woman" : "man").padEnd(6)} elected at count ${at}`
  );
});

// --- invariants ----------------------------------------------------------
const errs: string[] = [];
if (result.elected.length !== SEATS) errs.push(`seat count ${result.elected.length}`);
if (new Set(result.elected).size !== result.elected.length) errs.push("duplicate winner");
if (wonW < WOMEN_FLOOR) errs.push("women floor violated");
if (result.elected.some((c) => result.eliminated.includes(c))) errs.push("elected and eliminated");
rule(errs.length ? "INVARIANTS FAILED" : "INVARIANTS OK");
errs.forEach((e) => line("  " + e));
