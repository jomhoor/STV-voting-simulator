/**
 * Generate random, well-formed elections for differential testing against the
 * reference R implementation.
 *
 * Ballots are always valid (consecutive preferences from 1, no duplicates or
 * gaps) because ballot validation is our own addition — the point here is to
 * compare the *count*, not the input handling.
 *
 * A plain text format is used so the R side needs no JSON package:
 *
 *   #CASE <id> <M> <N> <nseats> <ties> <groupNseats> <groupMembers|->
 *   <comma-separated ranks, one line per ballot>
 */
import { writeFileSync } from "node:fs";
import { Rng } from "../../src/stv/rng";

export interface DiffCase {
  id: number;
  candidates: string[];
  ballots: number[][];
  nseats: number;
  ties: "f" | "b";
  /** 1-based candidate indices eligible for reserved seats. */
  groupMembers?: number[];
  groupNseats?: number;
}

export function generateCases(count: number, seed = 99): DiffCase[] {
  const rng = new Rng(seed);
  const cases: DiffCase[] = [];

  for (let id = 1; id <= count; id++) {
    const M = 3 + rng.int(6); // 3..8 candidates
    const N = 4 + rng.int(20); // 4..23 ballots
    const nseats = 1 + rng.int(Math.max(1, M - 1));
    const candidates = Array.from({ length: M }, (_, i) => `C${i + 1}`);

    const ballots: number[][] = [];
    for (let v = 0; v < N; v++) {
      const depth = 1 + rng.int(M);
      const order = rng.shuffle(Array.from({ length: M }, (_, i) => i));
      const ballot = new Array<number>(M).fill(0);
      for (let k = 0; k < depth; k++) ballot[order[k]] = k + 1;
      ballots.push(ballot);
    }

    const c: DiffCase = {
      id,
      candidates,
      ballots,
      nseats,
      ties: rng.next() < 0.5 ? "f" : "b",
    };

    // A third of the cases get a single reserved group — the only form the
    // reference implementation supports.
    if (rng.next() < 0.34 && M >= 3) {
      const size = 1 + rng.int(M - 1);
      const members = rng
        .shuffle(Array.from({ length: M }, (_, i) => i + 1))
        .slice(0, size)
        .sort((a, b) => a - b);
      const g = rng.int(Math.min(size, nseats) + 1);
      if (g > 0) {
        c.groupMembers = members;
        c.groupNseats = g;
      }
    }

    cases.push(c);
  }

  return cases;
}

export function serialize(cases: DiffCase[]): string {
  const lines: string[] = [];
  for (const c of cases) {
    lines.push(
      `#CASE ${c.id} ${c.candidates.length} ${c.ballots.length} ${c.nseats} ${c.ties} ${
        c.groupNseats ?? 0
      } ${c.groupMembers ? c.groupMembers.join(",") : "-"}`
    );
    for (const b of c.ballots) lines.push(b.join(","));
  }
  return lines.join("\n") + "\n";
}

const argv = process.argv.slice(2).filter((a) => a !== "--");
const count = Number(argv[0] ?? 500);
const out = argv[1] ?? "tools/difftest/cases.txt";
const cases = generateCases(count);
writeFileSync(out, serialize(cases));
console.log(`wrote ${cases.length} cases to ${out}`);
