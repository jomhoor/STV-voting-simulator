import { Rng } from "../../src/stv/rng";

/**
 * A synthetic 72-candidate election, used by the feasibility and pipeline
 * tests. No relation to any real list.
 *
 * The overlaps are deliberate. C06 and C07 are the only two `ethnicity-C`
 * candidates and are *also* two of the three `orientation-Y` candidates, so a
 * floor of 2 on each is impossible even though each looks satisfiable alone.
 * That is the case a per-category check cannot see.
 *
 * The same list is in `candidates.txt` for pasting into the Feasibility tab.
 */
export const CANDIDATE_LIST = `C01: woman, ethnicity-A
C02: woman, ethnicity-A
C03: woman, ethnicity-A, orientation-X
C04: woman, ethnicity-B
C05: woman, ethnicity-B
C06: woman, ethnicity-C, orientation-Y
C07: woman, ethnicity-C, orientation-Y
C08: woman
C09: woman
C10: woman
C11: woman
C12: woman
C13: woman
C14: woman
C15: woman
C16: woman
C17: woman
C18: woman
C19: woman
C20: woman
C21: woman
C22: woman
C23: woman
C24: woman
C25: woman
C26: woman
C27: man, ethnicity-A
C28: man, ethnicity-A
C29: man, ethnicity-A
C30: man, ethnicity-A
C31: man, ethnicity-A
C32: man, ethnicity-B
C33: man, ethnicity-B
C34: man, ethnicity-B
C35: man, ethnicity-B
C36: man, orientation-X
C37: man, orientation-X
C38: man, orientation-X
C39: man, orientation-X
C40: man, orientation-X
C41: man, orientation-X
C42: man, orientation-Y
C43: man
C44: man
C45: man
C46: man
C47: man
C48: man
C49: man
C50: man
C51: man
C52: man
C53: man
C54: man
C55: man
C56: man
C57: man
C58: man
C59: man
C60: man
C61: man
C62: man
C63: man
C64: man
C65: man
C66: man
C67: man
C68: man
C69: man
C70: man
C71: man
C72: man`;

export const SEATS = 36;

/**
 * 400 ballots ranking 12 candidates each, from a shared appeal ordering plus
 * private taste, so the count has structure rather than being noise.
 */
export function buildBallots(seed = 4242, voters = 400, depth = 12): number[][] {
  const rng = new Rng(seed);
  const n = CANDIDATE_LIST.split("\n").length;
  const quality = Array.from({ length: n }, () => rng.next());

  const ballots: number[][] = [];
  for (let v = 0; v < voters; v++) {
    const scored = quality.map((q, j) => ({ j, s: 3 * q + rng.next() * 2 }));
    scored.sort((a, b) => b.s - a.s);
    const row = new Array<number>(n).fill(0);
    for (let k = 0; k < depth; k++) row[scored[k].j] = k + 1;
    ballots.push(row);
  }
  return ballots;
}

export const CANDIDATE_IDS = CANDIDATE_LIST.split("\n").map(
  (l) => l.slice(0, l.indexOf(":"))
);

/** A disjoint assignment that satisfies every floor; see the tests. */
export const WORKABLE_FLOORS = {
  woman: 11,
  "ethnicity-A": 2,
  "ethnicity-B": 2,
  "ethnicity-C": 2,
  "orientation-X": 2,
  "orientation-Y": 1,
};
