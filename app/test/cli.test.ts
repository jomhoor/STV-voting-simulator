import { describe, expect, it } from "vitest";
import { jsonReport, textReport } from "../src/cli/report";
import { readRules } from "../src/cli/rules";
import { toBlt } from "../src/export/release";
import { parseBallots } from "../src/import/parse";
import { stv } from "../src/stv/stv";
import { CANDIDATE_IDS, SEATS, buildBallots } from "./fixtures/election";

const ballots = buildBallots();
const file = toBlt(ballots, CANDIDATE_IDS, {
  seats: SEATS,
  title: "Synthetic test election",
});
const parsed = parseBallots(file);
const NAMES = parsed.candidates;

const RULES = {
  title: "Synthetic test election",
  seats: 36,
  quota: "droop",
  quotaDeclines: true,
  tieBreak: "ordered",
  seed: 1234,
  reserved: [
    { name: "Ethnicity C", seats: 2, candidates: ["C06", "C07"] },
    { name: "Orientation Y", seats: 1, candidates: ["C42"] },
  ],
};

describe("reading the rules", () => {
  it("turns a written rule into engine options", () => {
    const r = readRules(RULES, NAMES, SEATS);
    expect(r.errors).toEqual([]);
    expect(r.options.nseats).toBe(36);
    expect(r.options.ties).toBe("o");
    expect(r.options.seed).toBe(1234);
    expect(r.options.quotaHare).toBeUndefined();
    expect(r.options.constantQuota).toBe(false);
    expect(r.options.invalidPartial).toBe(true);
    expect(r.plan.groups).toHaveLength(2);
    expect(r.plan.groups[0].minSeats).toBe(2);
  });

  it("takes the seat count from the ballot file when the rules omit it", () => {
    const { seats: _drop, ...rest } = RULES;
    const r = readRules(rest, NAMES, 36);
    expect(r.errors).toEqual([]);
    expect(r.options.nseats).toBe(36);
  });

  it("refuses to choose when the two documents disagree about seats", () => {
    const r = readRules({ ...RULES, seats: 20 }, NAMES, 36);
    expect(r.errors.join(" ")).toMatch(
      /rules say 20 seats and the ballot file says 36/
    );
  });

  it("names a misspelt rule instead of ignoring it", () => {
    const r = readRules({ ...RULES, tiebreak: "forwards" }, NAMES, 36);
    expect(r.errors.join(" ")).toMatch(/"tiebreak" is not a rule/);
  });

  it("rejects a tie-break method it does not have", () => {
    const r = readRules({ ...RULES, tieBreak: "coin" }, NAMES, 36);
    expect(r.errors.join(" ")).toMatch(/"tieBreak" must be/);
  });

  it("reads a Hare quota and a fixed quota", () => {
    const r = readRules(
      { ...RULES, quota: "hare", quotaDeclines: false },
      NAMES,
      36
    );
    expect(r.errors).toEqual([]);
    expect(r.options.quotaHare).toBe(true);
    expect(r.options.constantQuota).toBe(true);
  });

  it("warns when no seed is declared, because a draw would be irreproducible", () => {
    const { seed: _drop, ...rest } = RULES;
    const r = readRules(rest, NAMES, 36);
    expect(r.errors).toEqual([]);
    expect(r.warnings.join(" ")).toMatch(/No seed is declared/);
  });

  it("names a withdrawn candidate that is not on the ballots", () => {
    const r = readRules({ ...RULES, withdrawn: ["C41", "C99"] }, NAMES, 36);
    expect(r.errors.join(" ")).toMatch(/"C99" is not a candidate/);
  });

  it("resolves withdrawals to indices", () => {
    const r = readRules({ ...RULES, withdrawn: ["C41"] }, NAMES, 36);
    expect(r.errors).toEqual([]);
    expect(r.options.withdrawn).toEqual([NAMES.indexOf("C41")]);
  });

  it("refuses a candidate placed in two reserved categories", () => {
    const r = readRules(
      {
        ...RULES,
        reserved: [
          { name: "A", seats: 1, candidates: ["C06"] },
          { name: "B", seats: 1, candidates: ["C06", "C07"] },
        ],
      },
      NAMES,
      36
    );
    expect(r.errors.join(" ")).toMatch(/only one reserved category/);
  });

  it("refuses to reserve more seats than exist", () => {
    const r = readRules(
      {
        ...RULES,
        seats: 2,
        reserved: [
          { name: "A", seats: 2, candidates: ["C06", "C07"] },
          { name: "B", seats: 1, candidates: ["C42"] },
        ],
      },
      NAMES,
      undefined
    );
    expect(r.errors.join(" ")).toMatch(/3 seats are reserved but only 2/);
  });

  it("rejects a document that is not an object", () => {
    expect(readRules([1, 2], NAMES).errors.join(" ")).toMatch(
      /not a JSON object/
    );
  });

  it("rejects a floor that is not a whole number", () => {
    const r = readRules(
      { ...RULES, reserved: [{ name: "A", seats: 1.5, candidates: ["C06"] }] },
      NAMES,
      36
    );
    expect(r.errors.join(" ")).toMatch(/not a whole number of seats/);
  });
});

describe("the report", () => {
  const rules = readRules(RULES, NAMES, SEATS);
  const result = stv(parsed.ballots, NAMES, rules.options);
  const opts = {
    source: "ballots.blt",
    ballotDigest: "a".repeat(64),
    title: "Synthetic test election",
    plan: rules.plan,
    warnings: rules.warnings,
  };
  const text = textReport(result, opts);

  it("names every elected candidate in the order they were elected", () => {
    const listed = text
      .slice(text.indexOf("\nElected\n"))
      .split("\n")
      .map((l) => /^\s*\d+\. (\S+)/.exec(l)?.[1])
      .filter(Boolean);
    expect(listed).toEqual(result.elected.map((c) => NAMES[c]));
    expect(listed).toHaveLength(SEATS);
  });

  it("reports every floor and whether it was met", () => {
    expect(text).toMatch(/Ethnicity C\s+2 seats\s+floor 2 met/);
    expect(text).toMatch(/Orientation Y\s+1 seat\s+floor 1 met/);
  });

  it("says how each tie was settled, in words", () => {
    if (result.ties.length === 0) return;
    expect(text).toContain("Tie-breaks");
    for (const t of result.ties) expect(text).toContain(NAMES[t.chosen]);
  });

  it("carries the digest of what it counted", () => {
    expect(text).toContain("a".repeat(64));
    expect(text).toContain("ballots.blt");
  });

  it("is byte-identical when the same count is reported twice", () => {
    const again = stv(parsed.ballots, NAMES, readRules(RULES, NAMES, SEATS).options);
    expect(textReport(again, opts)).toBe(text);
  });

  it("prints every candidate at every count under --counts", () => {
    const full = textReport(result, { ...opts, fullCounts: true });
    for (const n of NAMES) expect(full).toContain(n);
    expect(full).toContain("live total");
    expect(full).toContain("quota");
  });

  it("hands back the same count as JSON", () => {
    const doc = JSON.parse(jsonReport(result, opts));
    expect(doc.elected.map((e: { candidate: string }) => e.candidate)).toEqual(
      result.elected.map((c) => NAMES[c])
    );
    expect(doc.counts).toHaveLength(result.counts.length);
    expect(doc.seatsByGroup).toHaveLength(2);
    expect(doc.quotaAtStart).toBe(result.quotaAtStart);
  });

  it("reaches the same result as counting the ballots directly", () => {
    const direct = stv(parsed.ballots, NAMES, {
      nseats: SEATS,
      ties: "o",
      seed: 1234,
      invalidPartial: true,
      groups: rules.plan.groups,
    });
    expect(result.elected).toEqual(direct.elected);
  });
});

describe("a withdrawal declared in the rules", () => {
  it("changes the count the same way the engine's own option does", () => {
    const withDraw = readRules({ ...RULES, withdrawn: ["C41"] }, NAMES, SEATS);
    const viaRules = stv(parsed.ballots, NAMES, withDraw.options);
    const direct = stv(parsed.ballots, NAMES, {
      ...readRules(RULES, NAMES, SEATS).options,
      withdrawn: [NAMES.indexOf("C41")],
    });
    expect(viaRules.elected).toEqual(direct.elected);
    expect(viaRules.elected).not.toContain(NAMES.indexOf("C41"));
  });

  it("says in the report that the withdrawn were struck from the ballots", () => {
    const r = readRules({ ...RULES, withdrawn: ["C41"] }, NAMES, SEATS);
    const text = textReport(stv(parsed.ballots, NAMES, r.options), {
      plan: r.plan,
    });
    expect(text).toContain("Withdrawn before the count: C41");
    expect(text).toMatch(/ranks behind them closed up/);
  });
});
