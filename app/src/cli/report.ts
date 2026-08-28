import type { GroupPlan } from "../import/groups";
import type { StvResult, TieResolution } from "../stv/types";

/**
 * The count, written out as text a person can read and a machine can diff.
 *
 * Two people counting the same ballots under the same rules should get files
 * that differ in no byte. That rules out anything drawn from the clock, the
 * locale, or the order a directory happened to list; every number here comes
 * from the result and is formatted the same way every time.
 */

/** Plain-English gloss of the tie-break labels used by the vote package. */
const RESOLUTION_TEXT: Record<TieResolution, string> = {
  f: "forwards — settled at the earliest count where they differed",
  b: "backwards — settled at the latest count where they differed",
  fo: "forwards failed; the Ordered ranking settled it",
  bo: "backwards failed; the Ordered ranking settled it",
  fos: "forwards and Ordered both failed; settled by the declared random draw",
  bos: "backwards and Ordered both failed; settled by the declared random draw",
  o: "the Ordered ranking settled it",
  os: "Ordered could not separate them; settled by the declared random draw",
};

const fmt = (x: number, d = 3): string =>
  Math.abs(x) < 5e-10 ? "0" : x.toFixed(d).replace(/\.?0+$/, "");

const pad = (s: string, w: number): string => s + " ".repeat(Math.max(0, w - s.length));
const lpad = (s: string, w: number): string => " ".repeat(Math.max(0, w - s.length)) + s;

const rule = (title: string): string =>
  `\n${title}\n${"-".repeat(title.length)}\n`;

export interface ReportOptions {
  /** What the ballots were read from, and their digest. */
  source?: string;
  ballotDigest?: string;
  rulesSource?: string;
  rulesDigest?: string;
  title?: string;
  plan?: GroupPlan;
  warnings?: string[];
  /** Print every candidate's total at every count. */
  fullCounts?: boolean;
}

export function textReport(result: StvResult, opts: ReportOptions = {}): string {
  const out: string[] = [];
  const name = (c: number) => result.candidates[c];

  const groupOf = new Map<number, string>();
  for (const g of opts.plan?.groups ?? []) {
    for (const m of g.members) groupOf.set(m, g.name);
  }

  /* ---------------------------------------------------------------- header */

  out.push(opts.title ?? "STV count");
  out.push("=".repeat((opts.title ?? "STV count").length));
  if (opts.source) out.push(`Ballots      ${opts.source}`);
  if (opts.ballotDigest) out.push(`  sha256     ${opts.ballotDigest}`);
  if (opts.rulesSource) out.push(`Rules        ${opts.rulesSource}`);
  if (opts.rulesDigest) out.push(`  sha256     ${opts.rulesDigest}`);

  /* --------------------------------------------------------------- summary */

  out.push(rule("Summary").trimEnd());
  const standing = result.candidates.length - result.withdrawn.length;
  out.push(`Seats filled        ${result.elected.length}`);
  out.push(
    `Candidates          ${standing}` +
      (result.withdrawn.length ? ` (${result.withdrawn.length} withdrawn)` : "")
  );
  out.push(`Ballots counted     ${result.validBallots}`);
  if (result.invalidBallots.length) {
    out.push(`Ballots rejected    ${result.invalidBallots.length}`);
  }
  if (result.correctedBallots.length) {
    out.push(`Ballots truncated   ${result.correctedBallots.length}`);
  }
  if (result.emptiedByWithdrawal) {
    out.push(`Emptied by withdrawal ${result.emptiedByWithdrawal}`);
  }
  out.push(`Counts              ${result.counts.length}`);
  out.push(`Opening quota       ${fmt(result.quotaAtStart, 3)}`);
  out.push(`Ties broken         ${result.ties.length}`);

  if (result.withdrawn.length) {
    out.push("");
    out.push(
      `Withdrawn before the count: ${result.withdrawn.map(name).join(", ")}`
    );
    out.push(
      "Their preferences were struck from every ballot and the ranks behind them closed up."
    );
  }

  /* --------------------------------------------------------------- elected */

  out.push(rule("Elected").trimEnd());
  const w = Math.max(...result.elected.map((c) => name(c).length), 9);
  result.elected.forEach((c, i) => {
    const at = result.counts.find((r) => r.elected === c);
    const g = groupOf.get(c);
    out.push(
      `${lpad(String(i + 1), 3)}. ${pad(name(c), w)}  count ${lpad(
        String(at?.count ?? "?"),
        3
      )}${g ? `   ${g}` : ""}`
    );
  });

  /* ---------------------------------------------------------------- floors */

  if (opts.plan?.groups.length) {
    out.push(rule("Reserved seats").trimEnd());
    const gw = Math.max(...opts.plan.groups.map((g) => g.name.length), 8);
    for (const g of opts.plan.groups) {
      const won = result.seatsByGroup[g.id] ?? 0;
      const verdict =
        g.minSeats === 0
          ? `no floor — ${won} won on votes`
          : won > g.minSeats
            ? `floor ${g.minSeats} met, plus ${won - g.minSeats} won on votes`
            : won === g.minSeats
              ? `floor ${g.minSeats} met exactly`
              : `floor ${g.minSeats} NOT MET`;
      out.push(
        `${pad(g.name, gw)}  ${lpad(String(won), 3)} ${
          won === 1 ? "seat " : "seats"
        }   ${verdict}`
      );
    }
  }

  /* ------------------------------------------------------------ tie-breaks */

  out.push(rule("Tie-breaks").trimEnd());
  if (result.ties.length === 0) {
    out.push("None. No two candidates were level at any decision point.");
  } else {
    for (const t of result.ties) {
      out.push(
        `Count ${t.count}, for ${t.purpose}: ${t.tied.map(name).join(", ")}`
      );
      out.push(`  chose ${name(t.chosen)} — ${RESOLUTION_TEXT[t.resolution]}`);
    }
    const drawn = result.ties.filter((t) => t.resolution.endsWith("s"));
    if (drawn.length) {
      out.push("");
      out.push(
        `${drawn.length} of these reached the random draw, so the result depends on the declared seed.`
      );
    }
  }

  /* ----------------------------------------------------------- constraints */

  if (result.constraints.length) {
    out.push(rule("Where a reserved seat changed the outcome").trimEnd());
    for (const c of result.constraints) {
      out.push(`Count ${c.count}: ${c.message}`);
    }
  }

  /* ---------------------------------------------------------- the counting */

  out.push(rule("The count").trimEnd());
  if (opts.fullCounts) {
    out.push(fullCountTable(result));
  } else {
    const nw = Math.max(...result.candidates.map((n) => n.length), 10);
    out.push(
      `${lpad("#", 4)}  ${lpad("quota", 9)}  ${lpad("live", 10)}  ${pad("event", 11)}  ${pad("candidate", nw)}`
    );
    for (const row of result.counts) {
      const event =
        row.elected !== null
          ? ["elected", name(row.elected)]
          : row.eliminated !== null
            ? ["eliminated", name(row.eliminated)]
            : ["", ""];
      out.push(
        `${lpad(String(row.count), 4)}  ${lpad(fmt(row.quota, 3), 9)}  ${lpad(
          fmt(row.totalLive, 3),
          10
        )}  ${pad(event[0], 11)}  ${event[1]}`
      );
    }
    out.push("");
    out.push("Pass --counts for every candidate's total at every count.");
  }

  /* --------------------------------------------------------------- ballots */

  if (result.invalidBallots.length) {
    out.push(rule("Rejected ballots").trimEnd());
    for (const b of result.invalidBallots) {
      out.push(`Ballot ${b.index + 1}: ${b.reason}`);
    }
  }
  if (result.correctedBallots.length) {
    out.push(rule("Truncated ballots").trimEnd());
    out.push(
      `${result.correctedBallots.length} ballots were counted up to their last good preference.`
    );
    for (const b of result.correctedBallots.slice(0, 20)) {
      out.push(`Ballot ${b.index + 1}: ${b.from.join(",")} counted as ${b.to.join(",")}`);
    }
    if (result.correctedBallots.length > 20) {
      out.push(`... and ${result.correctedBallots.length - 20} more.`);
    }
  }

  if (opts.warnings?.length) {
    out.push(rule("Worth knowing").trimEnd());
    for (const m of opts.warnings) out.push(`- ${m}`);
  }

  return out.join("\n") + "\n";
}

/** Every candidate's total at every count: candidates down, counts across. */
function fullCountTable(result: StvResult): string {
  const nw = Math.max(...result.candidates.map((n) => n.length), 9);
  const cols = result.counts.map((r) => r.count);
  const cw = 10;

  const head =
    pad("candidate", nw) + cols.map((c) => lpad(`c${c}`, cw)).join("");
  const lines = [head, "-".repeat(head.length)];

  // Withdrawn candidates never held a vote, so listing them would be noise.
  const shown = result.candidates
    .map((_, i) => i)
    .filter((i) => !result.withdrawn.includes(i));

  for (const c of shown) {
    lines.push(
      pad(result.candidates[c], nw) +
        result.counts.map((r) => lpad(fmt(r.votes[c], 3), cw)).join("")
    );
  }
  lines.push("-".repeat(head.length));
  lines.push(
    pad("live total", nw) +
      result.counts.map((r) => lpad(fmt(r.totalLive, 3), cw)).join("")
  );
  lines.push(
    pad("quota", nw) +
      result.counts.map((r) => lpad(fmt(r.quota, 3), cw)).join("")
  );
  return lines.join("\n");
}

/** The same count as data, for anything that wants to check it mechanically. */
export function jsonReport(result: StvResult, opts: ReportOptions = {}): string {
  const name = (c: number) => result.candidates[c];
  const doc = {
    title: opts.title,
    source: opts.source,
    ballotDigest: opts.ballotDigest,
    rulesDigest: opts.rulesDigest,
    seats: result.elected.length,
    elected: result.elected.map((c, i) => ({
      seat: i + 1,
      candidate: name(c),
      count: result.counts.find((r) => r.elected === c)?.count ?? null,
    })),
    eliminated: result.eliminated.map(name),
    withdrawn: result.withdrawn.map(name),
    quotaAtStart: result.quotaAtStart,
    validBallots: result.validBallots,
    rejectedBallots: result.invalidBallots.length,
    truncatedBallots: result.correctedBallots.length,
    seatsByGroup: (opts.plan?.groups ?? []).map((g) => ({
      name: g.name,
      floor: g.minSeats,
      won: result.seatsByGroup[g.id] ?? 0,
    })),
    ties: result.ties.map((t) => ({
      count: t.count,
      purpose: t.purpose,
      tied: t.tied.map(name),
      chosen: name(t.chosen),
      resolution: t.resolution,
      explanation: RESOLUTION_TEXT[t.resolution],
    })),
    constraints: result.constraints.map((c) => ({
      count: c.count,
      kind: c.kind,
      candidates: c.candidates.map(name),
      message: c.message,
    })),
    counts: result.counts.map((r) => ({
      count: r.count,
      quota: r.quota,
      totalLive: r.totalLive,
      elected: r.elected === null ? null : name(r.elected),
      eliminated: r.eliminated === null ? null : name(r.eliminated),
      votes: Object.fromEntries(result.candidates.map((n, i) => [n, r.votes[i]])),
    })),
  };
  return JSON.stringify(doc, null, 2) + "\n";
}
