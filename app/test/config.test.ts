import { describe, expect, it } from "vitest";
import {
  initialState,
  setGroupCandidates,
  setReservedSeats,
  setSeats,
  setTotalCandidates,
  setVoterSharePercent,
  sharesInUse,
} from "../src/config/model";
import { hasErrors, invalidFields, validate } from "../src/config/validate";
import { checkImport, resolveWithdrawn } from "../src/import/check";
import { parseGroupPlan } from "../src/import/groups";
import { parseBallots } from "../src/import/parse";

/**
 * The configuration panel is a thin renderer over these two modules: it asks
 * `validate` what is wrong and `invalidFields` which boxes to mark red. Testing
 * them directly covers the behaviour without pulling a browser into the test
 * run — what the panel adds on top is one loop that toggles a class.
 */
describe("configuration", () => {
  it("changes only the field that was set", () => {
    const state = initialState();
    const before = state.groups.map((g) => g.candidates);

    setGroupCandidates(state, 0, 19);

    expect(state.groups[0].candidates).toBe(19);
    expect(state.groups.slice(1).map((g) => g.candidates)).toEqual(
      before.slice(1)
    );
    // The declared field size is not quietly rewritten to match, either.
    expect(state.totalCandidates).toBe(72);
  });

  it("marks the field size wrong when the groups do not add up", () => {
    const state = initialState();
    setGroupCandidates(state, 0, 19);

    const issues = validate(state);
    expect(invalidFields(issues)).toContain("total");
    expect(issues.map((i) => i.message).join(" ")).toMatch(
      /add up to 61, not the 72 candidates declared — 11 short/
    );
    expect(hasErrors(issues)).toBe(true);
  });

  it("clears once the numbers reconcile", () => {
    const state = initialState();
    setGroupCandidates(state, 0, 19);
    setTotalCandidates(state, 61);

    expect(invalidFields(validate(state)).has("total")).toBe(false);
    expect(hasErrors(validate(state))).toBe(false);
  });

  it("says which way the mismatch runs", () => {
    const state = initialState();
    setTotalCandidates(state, 60);
    expect(validate(state).map((i) => i.message).join(" ")).toMatch(
      /12 too many/
    );
  });

  it("leaves an over-committed floor standing and marks the seats", () => {
    const state = initialState();
    setReservedSeats(state, 0, 30);

    // The panel used to cap this at the seat count. Silently correcting the
    // number is exactly what hides an unworkable set of quotas until the count.
    expect(state.groups[0].minSeats).toBe(30);
    expect(invalidFields(validate(state))).toContain("seats");
  });

  it("does not trim floors when the chamber shrinks", () => {
    const state = initialState();
    setReservedSeats(state, 0, 6);
    setSeats(state, 4);

    expect(state.groups[0].minSeats).toBe(6);
    expect(invalidFields(validate(state))).toContain("seats");
  });
});

describe("share of the electorate", () => {
  it("is set as a whole percentage and stored as a fraction", () => {
    const state = initialState();
    setVoterSharePercent(state, 0, 45);

    expect(state.groups[0].voterShare).toBeCloseTo(0.45);
    expect(state.groups[1].voterShare).toBeCloseTo(0.4);
  });

  it("is flagged when the declared shares do not make a whole electorate", () => {
    const state = initialState();
    setVoterSharePercent(state, 0, 45);

    const issues = validate(state);
    expect(invalidFields(issues)).toContain("shares");
    expect(issues.map((i) => i.message).join(" ")).toMatch(
      /add up to 95%, not 100%/
    );
  });

  it("is not checked at all once the shares are turned off", () => {
    const state = initialState();
    setVoterSharePercent(state, 0, 45);
    state.equalVoterShares = true;

    expect(sharesInUse(state)).toBe(false);
    expect(invalidFields(validate(state)).has("shares")).toBe(false);
    expect(hasErrors(validate(state))).toBe(false);
  });

  it("is not checked for a self-voting electorate either", () => {
    const state = initialState();
    setVoterSharePercent(state, 0, 45);
    state.selfVoting = true;

    expect(sharesInUse(state)).toBe(false);
    expect(invalidFields(validate(state)).has("shares")).toBe(false);
  });
});

/** The imported-ballot panel is the same shape: a renderer over `checkImport`. */
describe("imported elections", () => {
  const FILE = `4 2\n1 1 2 0\n1 2 1 0\n1 3 4 0\n0\n"A"\n"B"\n"C"\n"D"\n`;

  const check = (over: Partial<Parameters<typeof checkImport>[0]> = {}) => {
    const parsed = parseBallots(FILE);
    return checkImport({
      parsed,
      seats: 2,
      withdrawn: [],
      withdrawnErrors: [],
      ...over,
    });
  };

  it("accepts a readable file", () => {
    expect(check().errors).toEqual([]);
  });

  it("blocks a reserved-seat plan naming someone who is not standing", () => {
    const parsed = parseBallots(FILE);
    const plan = parseGroupPlan("Bloc (1): Zed", parsed.candidates);
    expect(check({ plan }).errors.join(" ")).toMatch(/not a candidate/);
  });

  it("blocks more seats than there are candidates left", () => {
    expect(check({ seats: 3, withdrawn: [0, 1] }).errors.join(" ")).toMatch(
      /only 2 candidates still standing after 2 withdrew/
    );
  });

  it("blocks a floor that a withdrawal has made unreachable", () => {
    const parsed = parseBallots(FILE);
    const plan = parseGroupPlan("Bloc (2): A, B", parsed.candidates);
    expect(check({ plan, withdrawn: [1] }).errors.join(" ")).toMatch(
      /only 1 of its candidates are still standing/
    );
  });

  it("warns rather than blocks when every seat is reserved", () => {
    const parsed = parseBallots(FILE);
    const plan = parseGroupPlan("Bloc (2): A, B", parsed.candidates);
    const { errors, warnings } = check({ plan });
    expect(errors).toEqual([]);
    expect(warnings.join(" ")).toMatch(/no seat is open to the field/);
  });

  it("passes the reader's own assumptions through as warnings", () => {
    const parsed = parseBallots(
      `Timestamp,Choice 1,Choice 2\n2026-08-01,A,B\n2026-08-02,B,A\n`
    );
    expect(check({ parsed }).warnings.join(" ")).toMatch(/Timestamp/);
  });
});

describe("withdrawal by name", () => {
  const NAMES = ["A01", "B02", "C03"];

  it("resolves names to indices, in order and without repeats", () => {
    expect(resolveWithdrawn("C03, A01, A01", NAMES)).toEqual({
      withdrawn: [0, 2],
      errors: [],
    });
  });

  it("ignores case and surrounding space", () => {
    expect(resolveWithdrawn("  b02 ", NAMES).withdrawn).toEqual([1]);
  });

  it("names a typo rather than silently dropping the withdrawal", () => {
    const { withdrawn, errors } = resolveWithdrawn("A01, A1", NAMES);
    expect(withdrawn).toEqual([0]);
    expect(errors.join(" ")).toMatch(/"A1" is not a candidate/);
  });

  it("treats an empty field as nobody withdrawing", () => {
    expect(resolveWithdrawn("  , ", NAMES)).toEqual({
      withdrawn: [],
      errors: [],
    });
  });
});
