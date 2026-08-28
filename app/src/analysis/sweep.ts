import { stv } from "../stv/stv";
import type { Ballots, Group, StvOptions, StvResult } from "../stv/types";

/**
 * Re-count one set of ballots under every rule the engine can be asked to
 * apply, so the question "would a different rule have elected different people"
 * is answered from the ballots rather than argued from first principles.
 *
 * The rules varied are the ones an organisation actually writes into a
 * procedure: which quota, whether the quota may fall as ballots exhaust, and
 * which tie-breaking family is tried first.
 */
export interface RuleVariant {
  id: string;
  quota: "droop" | "hare";
  quotaLabel: string;
  tie: "f" | "b" | "o";
  tieLabel: string;
  constantQuota: boolean;
}

export interface SweepRow {
  variant: RuleVariant;
  result?: StvResult;
  error?: string;
  /** Elected names, sorted, for set comparison. */
  elected: string[];
  /** Elected under this rule but not the baseline. */
  gained: string[];
  /** Elected under the baseline but not this rule. */
  lost: string[];
  /** Ties that a random draw had to settle. */
  draws: number;
}

export interface SweepReport {
  rows: SweepRow[];
  baseline: SweepRow;
  /** How many distinct sets of winners the rules produce between them. */
  distinctOutcomes: number;
  /** Candidates elected under every rule that ran. */
  alwaysElected: string[];
  /** Candidates elected under some rules but not others. */
  contested: string[];
}

const QUOTAS: { id: "droop" | "hare"; label: string }[] = [
  { id: "droop", label: "Droop" },
  { id: "hare", label: "Hare" },
];

const TIES: { id: "f" | "b" | "o"; label: string }[] = [
  { id: "f", label: "Forwards, then Ordered" },
  { id: "b", label: "Backwards, then Ordered" },
  { id: "o", label: "Ordered only" },
];

export function ruleVariants(): RuleVariant[] {
  const out: RuleVariant[] = [];
  for (const q of QUOTAS) {
    for (const constant of [false, true]) {
      for (const t of TIES) {
        out.push({
          id: `${q.id}-${constant ? "fixed" : "declining"}-${t.id}`,
          quota: q.id,
          quotaLabel: `${q.label}, ${constant ? "held at count 1" : "declining"}`,
          tie: t.id,
          tieLabel: t.label,
          constantQuota: constant,
        });
      }
    }
  }
  return out;
}

export interface SweepOptions {
  nseats: number;
  groups?: Group[];
  withdrawn?: number[];
  seed: number;
  eps?: number;
  invalidPartial?: boolean;
  /** Which variant the others are compared against. Defaults to the first. */
  baselineId?: string;
}

export function sweep(
  ballots: Ballots,
  candidates: string[],
  options: SweepOptions
): SweepReport {
  const variants = ruleVariants();

  const run = (variant: RuleVariant): SweepRow => {
    const opts: StvOptions = {
      nseats: options.nseats,
      groups: options.groups,
      withdrawn: options.withdrawn,
      seed: options.seed,
      eps: options.eps,
      invalidPartial: options.invalidPartial,
      ties: variant.tie,
      quotaHare: variant.quota === "hare",
      constantQuota: variant.constantQuota,
    };
    try {
      const result = stv(ballots, candidates, opts);
      return {
        variant,
        result,
        elected: result.elected.map((c) => candidates[c]).sort(),
        gained: [],
        lost: [],
        draws: result.ties.filter((t) => t.resolution.endsWith("s")).length,
      };
    } catch (err) {
      return {
        variant,
        error: err instanceof Error ? err.message : String(err),
        elected: [],
        gained: [],
        lost: [],
        draws: 0,
      };
    }
  };

  const rows = variants.map(run);
  const baseline =
    rows.find((r) => r.variant.id === options.baselineId) ??
    rows.find((r) => !r.error) ??
    rows[0];

  const base = new Set(baseline.elected);
  for (const row of rows) {
    if (row.error) continue;
    const mine = new Set(row.elected);
    row.gained = row.elected.filter((n) => !base.has(n));
    row.lost = baseline.elected.filter((n) => !mine.has(n));
  }

  const ran = rows.filter((r) => !r.error);
  const signatures = new Set(ran.map((r) => r.elected.join(" ")));
  const counts = new Map<string, number>();
  for (const row of ran) {
    for (const name of row.elected) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const alwaysElected = [...counts]
    .filter(([, n]) => n === ran.length)
    .map(([name]) => name)
    .sort();
  const contested = [...counts]
    .filter(([, n]) => n < ran.length)
    .map(([name]) => name)
    .sort();

  return {
    rows,
    baseline,
    distinctOutcomes: signatures.size,
    alwaysElected,
    contested,
  };
}
