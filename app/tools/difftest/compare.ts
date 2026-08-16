/**
 * Compare the TypeScript engine against the reference R implementation.
 *
 *   npx vite-node tools/difftest/compare.ts cases.txt reference.txt
 *
 * Divergences are triaged, because not every difference is a defect:
 *
 *  - Cases the reference resolved with a random draw ("fos"/"bos") cannot match,
 *    since R's Mersenne-Twister and our mulberry32 are different generators.
 *    These are reported separately, not counted as failures.
 *  - Everything else is a genuine disagreement about the count.
 */
import { readFileSync } from "node:fs";
import { stv } from "../../src/stv/stv";
import type { Group } from "../../src/stv/types";

interface Case {
  id: number;
  candidates: string[];
  ballots: number[][];
  nseats: number;
  ties: "f" | "b";
  groupMembers?: number[];
  groupNseats?: number;
}

interface Reference {
  id: number;
  elected?: string[];
  eliminated?: string[];
  ties?: string[];
  quota?: number[];
  /** Per-count vote totals: pref[count][candidate]. */
  pref?: number[][];
  error?: string;
}

function parseCases(text: string): Case[] {
  const lines = text.split("\n");
  const cases: Case[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith("#CASE")) continue;
    const [, id, M, N, nseats, ties, gseats, gmemb] = lines[i].split(" ");
    const m = Number(M);
    const n = Number(N);
    const ballots: number[][] = [];
    for (let r = 1; r <= n; r++) {
      ballots.push(lines[i + r].split(",").map(Number));
    }
    const c: Case = {
      id: Number(id),
      candidates: Array.from({ length: m }, (_, k) => `C${k + 1}`),
      ballots,
      nseats: Number(nseats),
      ties: ties === "b" ? "b" : "f",
    };
    if (Number(gseats) > 0 && gmemb !== "-") {
      c.groupNseats = Number(gseats);
      c.groupMembers = gmemb.split(",").map(Number);
    }
    cases.push(c);
    i += n;
  }
  return cases;
}

function parseReference(text: string): Map<number, Reference> {
  const out = new Map<number, Reference>();
  let current: Reference | null = null;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line.startsWith("RESULT ")) {
      current = { id: Number(line.slice(7)) };
      out.set(current.id, current);
    } else if (!current) {
      continue;
    } else if (line.startsWith("ELECTED")) {
      const v = line.slice(7).trim();
      current.elected = v ? v.split(",") : [];
    } else if (line.startsWith("ELIM")) {
      const v = line.slice(4).trim();
      current.eliminated = v ? v.split(",") : [];
    } else if (line.startsWith("TIES")) {
      const v = line.slice(4).trim();
      current.ties = v ? v.split(",").filter(Boolean) : [];
    } else if (line.startsWith("QUOTA")) {
      const v = line.slice(5).trim();
      current.quota = v ? v.split(",").map(Number) : [];
    } else if (line.startsWith("PREF")) {
      const v = line.slice(4).trim();
      current.pref = v
        ? v.split("|").map((row) => row.split(",").map(Number))
        : [];
    } else if (line.startsWith("ERROR")) {
      current.error = line.slice(5).trim();
    }
  }
  return out;
}

const casesFile = process.argv[2] ?? "tools/difftest/cases.txt";
const refFile = process.argv[3] ?? "tools/difftest/reference.txt";

const cases = parseCases(readFileSync(casesFile, "utf8"));
const refs = parseReference(readFileSync(refFile, "utf8"));

let agreed = 0;
let sampled = 0;
let refErrors = 0;
let ourErrors = 0;
const mismatches: string[] = [];

for (const c of cases) {
  const ref = refs.get(c.id);
  if (!ref) continue;

  if (ref.error) {
    refErrors++;
    continue;
  }

  const groups: Group[] | undefined = c.groupMembers
    ? [
        {
          id: "g",
          name: "Group",
          members: c.groupMembers.map((i) => i - 1),
          minSeats: c.groupNseats!,
        },
      ]
    : undefined;

  let ours;
  try {
    ours = stv(c.ballots, c.candidates, {
      nseats: c.nseats,
      ties: c.ties,
      groups,
      referenceGroupShortcut: process.env.R_COMPAT === "1",
    });
  } catch (err) {
    ourErrors++;
    mismatches.push(
      `case ${c.id}: we threw "${err instanceof Error ? err.message : err}" but R produced ${ref.elected?.join(",")}`
    );
    continue;
  }

  // A draw was involved on the reference side, so the two RNGs cannot agree.
  if (ref.ties?.some((t) => t.endsWith("s"))) {
    sampled++;
    continue;
  }

  const oursElected = ours.elected.map((i) => ours.candidates[i]);
  const oursElim = ours.eliminated.map((i) => ours.candidates[i]);
  const problems: string[] = [];

  if (
    oursElected.length !== ref.elected!.length ||
    !oursElected.every((n, k) => n === ref.elected![k])
  ) {
    problems.push(
      `elected order\n      R  : ${ref.elected!.join(", ")}\n      us : ${oursElected.join(", ")}`
    );
  }

  if (
    ref.eliminated &&
    (oursElim.length !== ref.eliminated.length ||
      !oursElim.every((n, k) => n === ref.eliminated![k]))
  ) {
    problems.push(
      `elimination order\n      R  : ${ref.eliminated.join(", ")}\n      us : ${oursElim.join(", ")}`
    );
  }

  if (ref.quota?.length) {
    const oursQ = ours.counts.map((r) => r.quota);
    const n = Math.min(oursQ.length, ref.quota.length);
    for (let k = 0; k < n; k++) {
      if (Math.abs(oursQ[k] - ref.quota[k]) > 1e-5) {
        problems.push(
          `quota at count ${k + 1}: R ${ref.quota[k]} vs us ${oursQ[k].toFixed(6)}`
        );
        break;
      }
    }
    if (oursQ.length !== ref.quota.length) {
      problems.push(`count length: R ${ref.quota.length} vs us ${oursQ.length}`);
    }
  }

  if (ref.pref?.length) {
    outer: for (let k = 0; k < Math.min(ref.pref.length, ours.counts.length); k++) {
      for (let j = 0; j < c.candidates.length; j++) {
        const a = ours.counts[k].votes[j];
        const b = ref.pref[k][j];
        if (Number.isFinite(b) && Math.abs(a - b) > 1e-5) {
          problems.push(
            `votes at count ${k + 1} for ${c.candidates[j]}: R ${b} vs us ${a.toFixed(6)}`
          );
          break outer;
        }
      }
    }
  }

  if (problems.length === 0) {
    agreed++;
  } else {
    mismatches.push(
      `case ${c.id} (${c.candidates.length} cands, ${c.ballots.length} ballots, ` +
        `${c.nseats} seats, ties=${c.ties}` +
        (c.groupNseats
          ? `, group ${c.groupMembers!.join("/")} min ${c.groupNseats}`
          : "") +
        `)\n    ` +
        problems.join("\n    ") +
        `\n    R ties: [${(ref.ties ?? []).join(" ")}]  our ties: [${ours.ties
          .map((t) => t.resolution)
          .join(" ")}]`
    );
  }
}

console.log("=== differential test vs the R `vote` package ===");
console.log(`cases compared            : ${cases.length}`);
console.log(`identical elected order   : ${agreed}`);
console.log(`skipped (reference drew)  : ${sampled}`);
console.log(`reference errored         : ${refErrors}`);
console.log(`we errored, R did not     : ${ourErrors}`);
console.log(`DISAGREEMENTS             : ${mismatches.length}`);
if (mismatches.length) {
  const limit = process.env.DIFF_ALL ? mismatches.length : 15;
  console.log(`\n--- showing ${Math.min(limit, mismatches.length)} of ${mismatches.length} ---`);
  mismatches.slice(0, limit).forEach((m) => console.log("  " + m));
}
