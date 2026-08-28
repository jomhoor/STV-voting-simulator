import type { Ballots } from "../stv/types";

/**
 * Produce the ballot file that gets published with the result.
 *
 * The publication has to do two things at once: let anyone re-run the count,
 * and carry nothing about who cast what. The second is achieved by putting the
 * ballots into a **canonical form** rather than by shuffling them:
 *
 * - Identical ballots are merged into one line with a weight, which BLT
 *   supports natively. A ballot shared with others stops being a distinct
 *   record at all.
 * - The lines are then sorted by their preference lists. The order of the file
 *   is a function of its contents alone, so the order in which ballots arrived
 *   is not merely hidden but absent.
 *
 * A shuffle would also destroy arrival order, but only if the shuffle was
 * honest, which nobody can check. A canonical order is checkable: re-derive it
 * and compare. That is also what makes the file's hash worth committing to,
 * since two people counting the same election produce byte-identical files.
 */
export interface BallotLine {
  /** 1-based candidate numbers, in preference order. */
  prefs: number[];
  /** How many voters cast exactly this ballot. */
  weight: number;
}

/** Merge identical ballots and sort the result by preference list. */
export function canonicalise(ballots: Ballots): BallotLine[] {
  const byKey = new Map<string, BallotLine>();

  for (const ballot of ballots) {
    // Rank -> candidate, skipping the unranked, so the ballot becomes the
    // preference list a reader would recognise.
    const ranked = ballot
      .map((rank, candidate) => ({ rank, candidate }))
      .filter((x) => x.rank > 0)
      .sort((a, b) => a.rank - b.rank)
      .map((x) => x.candidate + 1);

    if (ranked.length === 0) continue;
    const key = ranked.join(" ");
    const seen = byKey.get(key);
    if (seen) seen.weight++;
    else byKey.set(key, { prefs: ranked, weight: 1 });
  }

  return [...byKey.values()].sort((a, b) => compare(a.prefs, b.prefs));
}

/** Lexicographic, with the shorter list first when one is a prefix of the other. */
function compare(a: number[], b: number[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return a.length - b.length;
}

export interface ReleaseOptions {
  seats: number;
  title?: string;
  /**
   * Indices of candidates withdrawn before the count. BLT records these as
   * negative ids, and they must be in the published file: a reader who counted
   * it without them would get a different result and reasonably conclude the
   * published one was wrong.
   */
  withdrawn?: number[];
  /**
   * Lines recording the rules the count was run under. Written as BLT comments,
   * which every reader ignores, so the file still counts anywhere.
   */
  provenance?: string[];
}

/**
 * Write the ballots as a BLT file — the OpaVote / OpenSTV interchange format,
 * which this app also reads. Publishing this file is what lets a member
 * re-run the whole election, under these rules or any other.
 */
export function toBlt(
  ballots: Ballots,
  candidates: string[],
  options: ReleaseOptions
): string {
  const lines = canonicalise(ballots);
  const out: string[] = [];

  for (const note of options.provenance ?? []) out.push(`# ${note}`);
  if (options.provenance?.length) out.push("#");

  out.push(`${candidates.length} ${options.seats}`);
  const withdrawn = [...new Set(options.withdrawn ?? [])].sort((a, b) => a - b);
  if (withdrawn.length) out.push(withdrawn.map((c) => `-${c + 1}`).join(" "));
  for (const { prefs, weight } of lines) {
    out.push(`${weight} ${prefs.join(" ")} 0`);
  }
  out.push("0");
  for (const name of candidates) out.push(`"${quotable(name)}"`);
  if (options.title) out.push(`"${quotable(options.title)}"`);

  return out.join("\n") + "\n";
}

/** BLT gives one line to each name, so a quote or a line break has to go. */
function quotable(text: string): string {
  return text.replace(/"/g, "'").replace(/\s+/g, " ").trim();
}

/**
 * How many published ballots are unique to the one voter who cast them.
 *
 * This is the number that decides whether publishing is safe. A ballot shared
 * with nobody else is a fingerprint: anyone who can guess how a person ranks
 * can find them in the file. A deep ranking of a large field is very nearly
 * always unique, so this figure is usually close to 100% and should be read
 * before the file is released, not after.
 */
export interface UniquenessReport {
  ballots: number;
  distinct: number;
  /** Ballots whose preference list no other voter cast. */
  unique: number;
  uniqueShare: number;
  /** The largest number of voters sharing one preference list. */
  largestGroup: number;
}

export function uniqueness(ballots: Ballots): UniquenessReport {
  const lines = canonicalise(ballots);
  const counted = lines.reduce((s, l) => s + l.weight, 0);
  const unique = lines.filter((l) => l.weight === 1).length;
  return {
    ballots: counted,
    distinct: lines.length,
    unique,
    uniqueShare: counted ? unique / counted : 0,
    largestGroup: lines.reduce((m, l) => Math.max(m, l.weight), 0),
  };
}

/** SHA-256 of the released file, for the commitment published alongside it. */
export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
