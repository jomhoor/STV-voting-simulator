import { describe, expect, it } from "vitest";
import { feasibility } from "../src/feasibility/check";
import type { Candidate } from "../src/feasibility/check";
import { parseCandidateList, parseFloors } from "../src/feasibility/parse";
import { seatsFromPercent } from "../src/seats";
import { CANDIDATE_LIST, WORKABLE_FLOORS } from "./fixtures/election";
import { feasibilityCard } from "../src/ui/feasibility";

const c = (id: string, ...categories: string[]): Candidate => ({ id, categories });

/** Enough bodies that the seat count is never the binding constraint. */
const filler = (n: number) =>
  Array.from({ length: n }, (_, i) => c(`F${i + 1}`));

describe("the arithmetic", () => {
  it("reports the seats left open", () => {
    const r = feasibility({
      candidates: [c("A", "women"), c("B", "women"), ...filler(10)],
      seats: 10,
      floors: { women: 2 },
    });
    expect(r.feasible).toBe(true);
    expect(r.totalFloors).toBe(2);
    expect(r.freeSeats).toBe(8);
  });

  it("refuses floors that overcommit the chamber", () => {
    const r = feasibility({
      candidates: [...filler(0), ...Array.from({ length: 8 }, (_, i) => c(`W${i}`, "women"))],
      seats: 6,
      floors: { women: 7 },
    });
    expect(r.feasible).toBe(false);
    expect(r.errors.join(" ")).toMatch(/add up to 7 seats but there are only 6/);
  });

  it("says when nothing is left to contest", () => {
    const r = feasibility({
      candidates: Array.from({ length: 6 }, (_, i) => c(`W${i}`, "women")),
      seats: 3,
      floors: { women: 3 },
    });
    expect(r.feasible).toBe(true);
    expect(r.freeSeats).toBe(0);
    expect(r.warnings.join(" ")).toMatch(/no seat is open to the field/);
  });

  it("refuses a floor larger than the category", () => {
    const r = feasibility({
      candidates: [c("A", "bloc"), ...filler(10)],
      seats: 10,
      floors: { bloc: 2 },
    });
    expect(r.errors.join(" ")).toMatch(/bloc reserves 2 seats but only 1/);
  });
});

describe("the assignment", () => {
  /**
   * The case the whole checker exists for: each category is satisfiable alone,
   * and they are jointly impossible because they draw on the same people.
   */
  const overlapping = {
    candidates: [
      c("C06", "ethnicity-C", "orientation-Y"),
      c("C07", "ethnicity-C", "orientation-Y"),
      c("C42", "orientation-Y"),
      ...filler(20),
    ],
    seats: 20,
    floors: { "ethnicity-C": 2, "orientation-Y": 2 },
  };

  it("passes every check that can be done by eye", () => {
    const r = feasibility(overlapping);
    // Each floor fits its own category, and the floors fit the chamber.
    expect(r.categories.find((x) => x.name === "ethnicity-C")!.standing).toBe(2);
    expect(r.categories.find((x) => x.name === "orientation-Y")!.standing).toBe(3);
    expect(r.totalFloors).toBeLessThan(r.seats);
  });

  it("still finds it impossible, and names the pair", () => {
    const r = feasibility(overlapping);
    expect(r.feasible).toBe(false);
    expect(r.violation).toBeDefined();
    expect(r.violation!.categories.sort()).toEqual([
      "ethnicity-C",
      "orientation-Y",
    ]);
    expect(r.violation!.need).toBe(4);
    expect(r.violation!.available).toBe(3);
    expect(r.violation!.shared.sort()).toEqual(["C06", "C07"]);
    expect(r.errors.join(" ")).toMatch(/only 3 candidates qualify for any of them/);
  });

  it("becomes feasible when one floor comes down", () => {
    const r = feasibility({ ...overlapping, floors: { "ethnicity-C": 2, "orientation-Y": 1 } });
    expect(r.feasible).toBe(true);
  });

  it("becomes feasible when a candidate outside the overlap is added", () => {
    const r = feasibility({
      ...overlapping,
      candidates: [...overlapping.candidates, c("C99", "orientation-Y")],
    });
    expect(r.feasible).toBe(true);
  });

  it("names the smallest offending combination, not the whole plan", () => {
    const r = feasibility({
      candidates: [
        c("X1", "a", "b"),
        c("X2", "a", "b"),
        c("Y1", "c"),
        c("Y2", "c"),
        ...filler(20),
      ],
      seats: 20,
      floors: { a: 2, b: 2, c: 2 },
    });
    expect(r.feasible).toBe(false);
    expect(r.violation!.categories.sort()).toEqual(["a", "b"]);
  });

  it("hands back a declaration for every reserved seat when it works", () => {
    const r = feasibility({
      candidates: [
        c("A1", "women", "bloc"),
        c("A2", "women"),
        c("A3", "bloc"),
        ...filler(10),
      ],
      seats: 10,
      floors: { women: 2, bloc: 1 },
    });
    expect(r.feasible).toBe(true);

    const declared = Object.entries(r.assignment);
    expect(declared).toHaveLength(3);
    // Nobody is asked to declare a category they are not in, and nobody fills
    // two floors at once.
    for (const [id, cat] of declared) {
      const cand = r.categories && [
        c("A1", "women", "bloc"),
        c("A2", "women"),
        c("A3", "bloc"),
      ].find((x) => x.id === id)!;
      expect(cand!.categories).toContain(cat);
    }
    expect(new Set(declared.map(([id]) => id)).size).toBe(3);
  });
});

describe("headroom", () => {
  it("shows how far a floor could rise before the plan broke", () => {
    const r = feasibility({
      candidates: [
        c("A1", "women"),
        c("A2", "women"),
        c("A3", "women"),
        ...filler(10),
      ],
      seats: 10,
      floors: { women: 1 },
    });
    // Three women stand and there is room in the chamber, so the floor could be 3.
    expect(r.categories.find((x) => x.name === "women")!.headroom).toBe(3);
  });

  it("shows no slack when the overlap is what constrains it", () => {
    const r = feasibility({
      candidates: [
        c("C06", "ethnicity-C", "orientation-Y"),
        c("C07", "ethnicity-C", "orientation-Y"),
        c("C42", "orientation-Y"),
        ...filler(20),
      ],
      seats: 20,
      floors: { "ethnicity-C": 2, "orientation-Y": 1 },
    });
    expect(r.feasible).toBe(true);
    // orientation-Y has three candidates but cannot go above 1: the other two
    // are spoken for by ethnicity-C.
    const y = r.categories.find((x) => x.name === "orientation-Y")!;
    expect(y.standing).toBe(3);
    expect(y.headroom).toBe(1);
  });

  it("is limited by the chamber as well as by the people", () => {
    const r = feasibility({
      candidates: Array.from({ length: 20 }, (_, i) => c(`W${i}`, "women")),
      seats: 5,
      floors: { women: 2 },
    });
    expect(r.categories.find((x) => x.name === "women")!.headroom).toBe(5);
  });
});

describe("withdrawal", () => {
  it("can turn a workable plan into an impossible one", () => {
    const base = {
      candidates: [c("A1", "bloc"), c("A2", "bloc"), ...filler(10)],
      seats: 10,
      floors: { bloc: 2 },
    };
    expect(feasibility(base).feasible).toBe(true);
    const after = feasibility({ ...base, withdrawn: ["A2"] });
    expect(after.feasible).toBe(false);
    expect(after.errors.join(" ")).toMatch(/bloc reserves 2 seats but only 1/);
  });
});

describe("reading the two lists", () => {
  it("reads candidates and their categories", () => {
    const list = parseCandidateList("C01: woman, ethnicity-A\nC02: man\n");
    expect(list.errors).toEqual([]);
    expect(list.candidates).toEqual([
      { id: "C01", categories: ["woman", "ethnicity-A"] },
      { id: "C02", categories: ["man"] },
    ]);
    expect(list.categories).toEqual(["woman", "ethnicity-A", "man"]);
  });

  it("rejects a repeated candidate", () => {
    const list = parseCandidateList("C01: woman\nC01: man");
    expect(list.errors.join(" ")).toMatch(/C01 appears more than once/);
  });

  it("notes a candidate who declares nothing", () => {
    const list = parseCandidateList("C01:");
    expect(list.warnings.join(" ")).toMatch(/declares no category/);
  });

  it("reads the seats and the floors", () => {
    const f = parseFloors("seats: 36\nwoman: 11", ["woman"]);
    expect(f.errors).toEqual([]);
    expect(f.seats).toBe(36);
    expect(f.floors).toEqual({ woman: 11 });
  });

  it("turns a percentage into the integer it will actually use, and says so", () => {
    const f = parseFloors("seats: 36\nwoman: 30%", ["woman"]);
    expect(f.floors.woman).toBe(11);
    expect(f.warnings.join(" ")).toMatch(
      /30% of 36 seats is 10\.8, rounded up to 11/
    );
  });

  it("catches a floor naming a category nobody declared", () => {
    const f = parseFloors("seats: 10\nwomen: 2", ["woman"]);
    expect(f.errors.join(" ")).toMatch(/not a category any candidate declared/);
  });

  it("needs the seats before a percentage can mean anything", () => {
    const f = parseFloors("woman: 30%\nseats: 36", ["woman"]);
    expect(f.errors.join(" ")).toMatch(/seats have not been set yet/);
  });
});

describe("the test fixture", () => {
  const list = parseCandidateList(CANDIDATE_LIST);

  it("reads cleanly", () => {
    expect(list.errors).toEqual([]);
    expect(list.candidates).toHaveLength(72);
  });

  it("is feasible under floors that respect the overlap", () => {
    const r = feasibility({
      candidates: list.candidates,
      seats: 36,
      floors: WORKABLE_FLOORS,
    });
    expect(r.errors).toEqual([]);
    expect(r.feasible).toBe(true);
    expect(r.freeSeats).toBe(16);
    // Every reserved seat has someone declared for it.
    expect(Object.keys(r.assignment)).toHaveLength(20);
  });

  it("is infeasible the moment orientation-Y asks for two", () => {
    const r = feasibility({
      candidates: list.candidates,
      seats: 36,
      floors: { "ethnicity-C": 2, "orientation-Y": 2 },
    });
    expect(r.feasible).toBe(false);
    expect(r.violation!.categories.sort()).toEqual([
      "ethnicity-C",
      "orientation-Y",
    ]);
    expect(r.violation!.shared.sort()).toEqual(["C06", "C07"]);
  });
});

describe("percentages into seats", () => {
  it("does not invent a seat out of floating-point noise", () => {
    // Math.ceil((7 / 100) * 100) is 8. Forty such cases exist below 300 seats,
    // and each one would reserve a seat the rule never asked for.
    expect(seatsFromPercent(7, 100).seats).toBe(7);
    expect(seatsFromPercent(14, 50).seats).toBe(8 - 1);
    expect(seatsFromPercent(14, 200).seats).toBe(28);
  });

  it("agrees with exact arithmetic across every percentage and chamber size", () => {
    for (let pct = 0; pct <= 100; pct++) {
      for (let seats = 1; seats <= 300; seats++) {
        // The integer answer, computed without any division at all.
        const product = pct * seats;
        const want = Math.floor(product / 100) + (product % 100 === 0 ? 0 : 1);
        expect(seatsFromPercent(pct, seats).seats).toBe(want);
      }
    }
  });

  it("still rounds a genuine fraction up", () => {
    const got = seatsFromPercent(30, 36);
    expect(got.exact).toBe(10.8);
    expect(got.seats).toBe(11);
    expect(got.rounded).toBe(true);
  });

  it("reports a percentage that lands exactly as not rounded", () => {
    expect(seatsFromPercent(25, 36)).toEqual({ seats: 9, exact: 9, rounded: false });
  });
});

describe("the report card", () => {
  const workable = () =>
    feasibility({
      candidates: parseCandidateList(CANDIDATE_LIST).candidates,
      seats: 36,
      floors: WORKABLE_FLOORS,
    });

  it("leads with the verdict and the seats left open", () => {
    const html = feasibilityCard(workable(), []);
    expect(html).toMatch(/These floors can be met/);
    expect(html).toMatch(/<strong>16<\/strong>\s*are open/);
  });

  it("marks the constraints that bind", () => {
    const html = feasibilityCard(workable(), []);
    expect(html).toMatch(/binds/);
  });

  it("spells out an impossible pair rather than just failing", () => {
    const report = feasibility({
      candidates: parseCandidateList(CANDIDATE_LIST).candidates,
      seats: 36,
      floors: { "ethnicity-C": 2, "orientation-Y": 2 },
    });
    const html = feasibilityCard(report, []);
    expect(html).toMatch(/cannot all be met/);
    expect(html).toMatch(/need 4 seats between them, but only 3 candidates/);
    expect(html).toMatch(/Lower one of those floors by 1/);
    // The two people counted twice are named.
    expect(html).toMatch(/C06/);
    expect(html).toMatch(/C07/);
  });

  it("escapes a category name rather than letting it become markup", () => {
    const report = feasibility({
      candidates: [{ id: "A", categories: ["<script>"] }, { id: "B", categories: [] }],
      seats: 2,
      floors: { "<script>": 1 },
    });
    expect(feasibilityCard(report, [])).not.toMatch(/<script>/);
  });

  it("asks for input rather than reporting on nothing", () => {
    expect(feasibilityCard(null, [])).toMatch(/Describe the candidates/);
    expect(feasibilityCard(null, ["bad line"])).toMatch(/bad line/);
  });
});
