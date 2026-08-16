import { defaultConfig } from "../sim/generate";
import type { GroupSpec, SimConfig } from "../sim/generate";

export interface AppState extends SimConfig {
  /**
   * The candidate field size. This is authoritative: whenever a group's
   * candidate count changes, the other groups absorb the difference so the
   * groups always sum to exactly this number.
   */
  totalCandidates: number;
  tieMethod: "f" | "b" | "o";
  tieSeed: number;
}

export function initialState(): AppState {
  const base = defaultConfig();
  return {
    ...base,
    totalCandidates: base.groups.reduce((s, g) => s + g.candidates, 0),
    tieMethod: "f",
    tieSeed: 1234,
  };
}

const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));

const int = (v: number, fallback = 0) =>
  Number.isFinite(v) ? Math.round(v) : fallback;

/**
 * Split `target` across buckets in proportion to `weights`, as whole numbers
 * that sum to exactly `target`. Uses largest-remainder so the rounding error is
 * spread rather than dumped on one bucket.
 */
function distribute(target: number, weights: number[]): number[] {
  const n = weights.length;
  if (n === 0) return [];

  const totalWeight = weights.reduce((s, w) => s + w, 0);
  if (totalWeight <= 0) {
    // No basis for proportion — split as evenly as possible.
    const base = Math.floor(target / n);
    const out = new Array<number>(n).fill(base);
    let left = target - base * n;
    for (let i = 0; left > 0; i++, left--) out[i % n]++;
    return out;
  }

  const raw = weights.map((w) => (w / totalWeight) * target);
  const out = raw.map(Math.floor);
  let left = target - out.reduce((s, v) => s + v, 0);
  const byFraction = raw
    .map((r, i) => ({ i, frac: r - Math.floor(r) }))
    .sort((a, b) => b.frac - a.frac);
  for (let k = 0; left > 0; k++, left--) out[byFraction[k % n].i]++;
  return out;
}

/**
 * Set one group's candidate count, holding the field size fixed by
 * redistributing the difference across the other groups in proportion to their
 * current sizes. With a single group the field size follows the group instead.
 */
export function setGroupCandidates(
  state: AppState,
  index: number,
  value: number
): void {
  const total = state.totalCandidates;
  const next = clamp(int(value), 0, total);
  state.groups[index].candidates = next;

  const others = state.groups.filter((_, i) => i !== index);
  if (others.length === 0) {
    state.totalCandidates = next;
    return;
  }

  const shares = distribute(
    total - next,
    others.map((g) => g.candidates)
  );
  others.forEach((g, k) => (g.candidates = shares[k]));
  clampReservedToGroupSize(state);
}

/** Resize the field, scaling every group to keep their relative shares. */
export function setTotalCandidates(state: AppState, value: number): void {
  const total = Math.max(state.groups.length, int(value, state.totalCandidates));
  state.totalCandidates = total;
  const shares = distribute(
    total,
    state.groups.map((g) => g.candidates)
  );
  state.groups.forEach((g, i) => (g.candidates = shares[i]));
  clampReservedToGroupSize(state);
}

/**
 * Set a group's reserved-seat floor, capped so the floors can never claim more
 * seats than the election has. Returns the value actually applied, so the UI
 * can say when it clamped the input.
 */
export function setReservedSeats(
  state: AppState,
  index: number,
  value: number
): number {
  const others = state.groups.reduce(
    (s, g, i) => (i === index ? s : s + g.minSeats),
    0
  );
  const ceiling = Math.max(0, state.seats - others);
  const next = clamp(int(value), 0, ceiling);
  state.groups[index].minSeats = next;
  return next;
}

/** Set a group's floor as a percentage of the seats, rounding up. */
export function setReservedPercent(
  state: AppState,
  index: number,
  percent: number
): number {
  const pct = clamp(Number.isFinite(percent) ? percent : 0, 0, 100);
  return setReservedSeats(state, index, Math.ceil((pct / 100) * state.seats));
}

export function reservedPercent(state: AppState, group: GroupSpec): number {
  return state.seats > 0 ? (group.minSeats / state.seats) * 100 : 0;
}

export function setSeats(state: AppState, value: number): void {
  state.seats = Math.max(1, int(value, state.seats));
  // Floors can be left over-committed by a shrink; trim from the largest first
  // so the smallest, most deliberate floors survive.
  let over = totalReserved(state) - state.seats;
  if (over > 0) {
    const order = state.groups
      .map((g, i) => ({ i, n: g.minSeats }))
      .sort((a, b) => b.n - a.n);
    for (const { i } of order) {
      if (over <= 0) break;
      const cut = Math.min(over, state.groups[i].minSeats);
      state.groups[i].minSeats -= cut;
      over -= cut;
    }
  }
}

/** A floor can never exceed the number of candidates standing for that group. */
function clampReservedToGroupSize(state: AppState): void {
  for (const g of state.groups) {
    if (g.minSeats > g.candidates) g.minSeats = g.candidates;
  }
}

export function totalReserved(state: AppState): number {
  return state.groups.reduce((s, g) => s + g.minSeats, 0);
}

export function allocatedCandidates(state: AppState): number {
  return state.groups.reduce((s, g) => s + g.candidates, 0);
}

export function addGroup(state: AppState): void {
  const n = state.groups.length + 1;
  state.groups.push({
    id: `g${n}-${Date.now()}`,
    name: `Group ${n}`,
    code: `G${n}`,
    candidates: 0,
    minSeats: 0,
    voterShare: 0.2,
  });
  // Re-split the existing field so the new group starts with a real share.
  setTotalCandidates(state, state.totalCandidates);
}

export function removeGroup(state: AppState, index: number): void {
  if (state.groups.length <= 1) return;
  state.groups.splice(index, 1);
  setTotalCandidates(state, state.totalCandidates);
}

export function setGroupName(state: AppState, index: number, name: string): void {
  const group = state.groups[index];
  if (name === group.name) return;
  group.name = name;
  group.code = deriveCode(name);
  ensureUniqueCodes(state);
}

/** Initials of the group name, e.g. "Minority bloc" -> "MB". */
function deriveCode(name: string): string {
  const initials = name
    .trim()
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase())
    .join("");
  return initials.slice(0, 2) || "G";
}

export function ensureUniqueCodes(state: AppState): void {
  const used = new Set<string>();
  for (const g of state.groups) {
    let code = g.code || "G";
    for (let n = 2; used.has(code); n++) code = `${g.code}${n}`;
    used.add(code);
    g.code = code;
  }
}

/** The electorate size actually used, given the self-voting setting. */
export function effectiveVoters(state: AppState): number {
  return state.selfVoting ? state.totalCandidates : state.voters;
}
