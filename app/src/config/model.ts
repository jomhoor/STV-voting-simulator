import { seatsFromPercent } from "../seats";
import { defaultConfig } from "../sim/generate";
import type { GroupSpec, SimConfig } from "../sim/generate";

export interface AppState extends SimConfig {
  /**
   * The declared candidate field size. Nothing is derived from it: the groups
   * are entered by hand and this is the number they are checked against, so a
   * mismatch is reported rather than silently corrected.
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
    equalVoterShares: false,
    tieMethod: "f",
    tieSeed: 1234,
  };
}

const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));

const int = (v: number, fallback = 0) =>
  Number.isFinite(v) ? Math.round(v) : fallback;

/**
 * Set one group's candidate count. Only that group changes; if the groups no
 * longer sum to the declared field size, validation says so.
 */
export function setGroupCandidates(
  state: AppState,
  index: number,
  value: number
): void {
  state.groups[index].candidates = Math.max(0, int(value));
}

/** Set the declared field size. The groups are left exactly as they are. */
export function setTotalCandidates(state: AppState, value: number): void {
  state.totalCandidates = Math.max(0, int(value, state.totalCandidates));
}

/**
 * Set a group's reserved-seat floor. Floors that over-commit the chamber are
 * left standing and reported as an error: the arithmetic being visibly wrong is
 * the point, and quietly capping it hides the very problem worth seeing.
 */
export function setReservedSeats(
  state: AppState,
  index: number,
  value: number
): void {
  state.groups[index].minSeats = Math.max(0, int(value));
}

/** Set a group's floor as a percentage of the seats, rounding up. */
export function setReservedPercent(
  state: AppState,
  index: number,
  percent: number
): void {
  const pct = clamp(Number.isFinite(percent) ? percent : 0, 0, 100);
  setReservedSeats(state, index, seatsFromPercent(pct, state.seats).seats);
}

/**
 * Set a group's share of the electorate, entered as a whole percentage. Stored
 * as a fraction, and — like every other field — only this group changes.
 */
export function setVoterSharePercent(
  state: AppState,
  index: number,
  percent: number
): void {
  const pct = clamp(Number.isFinite(percent) ? percent : 0, 0, 100);
  state.groups[index].voterShare = pct / 100;
}

export function voterSharePercent(group: GroupSpec): number {
  return group.voterShare * 100;
}

/** The declared shares added up, in percentage points. */
export function totalVoterSharePercent(state: AppState): number {
  return state.groups.reduce((s, g) => s + voterSharePercent(g), 0);
}

/** Whether the declared shares are in use at all for this configuration. */
export function sharesInUse(state: AppState): boolean {
  return !state.selfVoting && !state.equalVoterShares;
}

export function reservedPercent(state: AppState, group: GroupSpec): number {
  return state.seats > 0 ? (group.minSeats / state.seats) * 100 : 0;
}

export function setSeats(state: AppState, value: number): void {
  state.seats = Math.max(1, int(value, state.seats));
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
}

export function removeGroup(state: AppState, index: number): void {
  if (state.groups.length <= 1) return;
  state.groups.splice(index, 1);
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
  return state.selfVoting ? allocatedCandidates(state) : state.voters;
}
