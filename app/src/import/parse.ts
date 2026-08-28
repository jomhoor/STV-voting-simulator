import type { Ballots } from "../stv/types";

/**
 * Readers for real ballots cast elsewhere, so a count run by another system can
 * be re-counted here under different rules.
 *
 * Three shapes are understood, covering what the common tools export:
 *
 * - **BLT** — the OpaVote / OpenSTV interchange format. Authoritative: it
 *   carries the seat count and the candidate names itself.
 * - **Rank grid CSV** — one column per candidate, each cell that candidate's
 *   rank on that ballot. This is the same shape the engine counts internally.
 * - **Choice list CSV** — one column per rank position, each cell the *name* of
 *   the candidate placed there. What survey tools and form builders produce.
 *
 * The shape is detected from the file. Every assumption made along the way is
 * returned in `notes` rather than applied silently.
 */
export interface ParsedBallots {
  format: "blt" | "rank-grid" | "choice-list";
  candidates: string[];
  /** One row per ballot: `ballots[voter][candidate]` = rank, 0 = unranked. */
  ballots: Ballots;
  /** Seats declared by the file, when the format carries one. */
  seats?: number;
  title?: string;
  /** Indices of candidates the file marks as withdrawn (BLT negative ids). */
  withdrawn: number[];
  /** What the reader had to assume or repair, in the order it happened. */
  notes: string[];
}

export class ImportError extends Error {}

/* ------------------------------------------------------------------ helpers */

const stripComment = (line: string) => {
  const hash = line.indexOf("#");
  return hash === -1 ? line : line.slice(0, hash);
};

/** Split one CSV line, honouring double-quoted fields with `""` escapes. */
function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else quoted = false;
      } else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === "," || ch === "\t" || ch === ";") {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

const isBlank = (s: string) => s.trim() === "";

/* ---------------------------------------------------------------- detection */

export function parseBallots(text: string): ParsedBallots {
  const trimmed = text.replace(/^﻿/, "").trim();
  if (!trimmed) throw new ImportError("The file is empty.");

  return looksLikeBlt(trimmed) ? parseBlt(trimmed) : parseCsv(trimmed);
}

/** A BLT file opens with two bare integers: candidate count and seat count. */
function looksLikeBlt(text: string): boolean {
  for (const raw of text.split(/\r?\n/)) {
    const line = stripComment(raw).trim();
    if (isBlank(line)) continue;
    return /^\d+\s+\d+$/.test(line);
  }
  return false;
}

/* --------------------------------------------------------------------- BLT */

function parseBlt(text: string): ParsedBallots {
  const notes: string[] = [];
  const lines = text
    .split(/\r?\n/)
    .map((l) => stripComment(l).trim())
    .filter((l) => !isBlank(l));

  const header = lines[0].split(/\s+/).map(Number);
  const [nCandidates, seats] = header;
  if (!Number.isInteger(nCandidates) || !Number.isInteger(seats)) {
    throw new ImportError(
      "The first line of a BLT file must be the candidate count and the seat count."
    );
  }

  let i = 1;
  const withdrawnIds: number[] = [];
  while (i < lines.length && lines[i].startsWith("-")) {
    for (const tok of lines[i].split(/\s+/)) {
      const id = Number(tok);
      if (Number.isInteger(id) && id < 0) withdrawnIds.push(-id);
    }
    i++;
  }

  // Ballot lines: weight, preferences, 0. A lone "0" ends the ballot section.
  const raw: { weight: number; prefs: number[] }[] = [];
  for (; i < lines.length; i++) {
    const tokens = lines[i].split(/\s+/);
    if (tokens.length === 1 && Number(tokens[0]) === 0) {
      i++;
      break;
    }
    const nums = tokens.map(Number);
    if (nums.some((n) => !Number.isFinite(n))) {
      throw new ImportError(
        `Line ${i + 1} of the ballot section is not a list of numbers: "${lines[i]}"`
      );
    }
    const weight = nums[0];
    const prefs = nums.slice(1);
    while (prefs.length && prefs[prefs.length - 1] === 0) prefs.pop();
    raw.push({ weight, prefs });
  }

  const names: string[] = [];
  for (; i < lines.length && names.length < nCandidates; i++) {
    names.push(lines[i].replace(/^"(.*)"$/, "$1"));
  }
  const title = i < lines.length ? lines[i].replace(/^"(.*)"$/, "$1") : undefined;

  if (names.length < nCandidates) {
    notes.push(
      `The file declares ${nCandidates} candidates but names only ${names.length}; the rest are numbered.`
    );
    while (names.length < nCandidates) names.push(`Candidate ${names.length + 1}`);
  }

  // Ballot weights are multiplicities: expand them into individual ballots, so
  // the count sees exactly the electorate the file describes.
  const ballots: Ballots = [];
  let expanded = 0;
  let skipped = 0;
  let rounded = 0;
  for (const { weight, prefs } of raw) {
    if (prefs.length === 0) {
      skipped += Math.max(1, Math.round(weight));
      continue;
    }
    const row = new Array<number>(nCandidates).fill(0);
    prefs.forEach((id, rank) => {
      if (id >= 1 && id <= nCandidates) row[id - 1] = rank + 1;
    });
    const copies = Math.max(1, Math.round(weight));
    if (copies !== weight) rounded++;
    for (let k = 0; k < copies; k++) ballots.push(row.slice());
    expanded += copies;
  }
  if (rounded) {
    notes.push(
      `${rounded} ballot lines had a fractional weight, which was rounded to a whole number of ballots.`
    );
  }
  if (raw.length !== expanded) {
    notes.push(
      `${raw.length} weighted lines expanded to ${expanded} ballots.`
    );
  }
  if (skipped) notes.push(`${skipped} ballots ranked nobody and were dropped.`);

  const withdrawn = [
    ...new Set(
      withdrawnIds.filter((id) => id >= 1 && id <= names.length).map((id) => id - 1)
    ),
  ].sort((a, b) => a - b);
  if (withdrawn.length) {
    notes.push(
      `The file withdraws ${withdrawn
        .map((c) => names[c])
        .join(", ")}. They are struck from every ballot before the count and the preferences behind them close up.`
    );
  }

  return {
    format: "blt",
    candidates: names,
    ballots,
    seats,
    title,
    withdrawn,
    notes,
  };
}

/* --------------------------------------------------------------------- CSV */

function parseCsv(text: string): ParsedBallots {
  const rows = text
    .split(/\r?\n/)
    .filter((l) => !isBlank(l))
    .map(splitCsvLine);
  if (rows.length < 2) {
    throw new ImportError(
      "The file needs a header row of column names and at least one ballot."
    );
  }

  const header = rows[0];
  const body = rows.slice(1);

  // Every filled cell numeric means the cells are ranks and the headers are
  // candidates; otherwise the cells are candidate names in rank order.
  const filled = body.flat().filter((c) => !isBlank(c));
  const numeric = filled.every((c) => /^\d+(\.0+)?$/.test(c));

  return numeric
    ? parseRankGrid(header, body)
    : parseChoiceList(header, body);
}

function parseRankGrid(header: string[], body: string[][]): ParsedBallots {
  const notes: string[] = [];
  const candidates = header.map((h, i) => h || `Column ${i + 1}`);
  const ballots: Ballots = [];
  let empty = 0;
  let overlong = 0;

  body.forEach((row) => {
    const out = new Array<number>(candidates.length).fill(0);
    let any = false;
    row.slice(0, candidates.length).forEach((cell, c) => {
      if (isBlank(cell)) return;
      const rank = Math.round(Number(cell));
      if (rank >= 1) {
        out[c] = rank;
        any = true;
      }
    });
    if (row.length > candidates.length) overlong++;
    if (any) ballots.push(out);
    else empty++;
  });

  if (overlong) {
    notes.push(
      `${overlong} rows had more columns than the header; the extra columns were ignored.`
    );
  }
  if (empty) notes.push(`${empty} rows ranked nobody and were dropped.`);
  notes.push(
    "Read as a rank grid: one column per candidate, each cell that candidate's rank."
  );
  return { format: "rank-grid", candidates, ballots, withdrawn: [], notes };
}

/** Columns that hold a ranked choice rather than metadata like a timestamp. */
function choiceColumns(header: string[]): number[] {
  const looksRanked = (h: string) =>
    /(^|[^a-z])(rank|choice|pref|preference|vote|\d+)([^a-z]|$)/i.test(h);
  const ranked = header
    .map((h, i) => (looksRanked(h) ? i : -1))
    .filter((i) => i >= 0);
  return ranked.length ? ranked : header.map((_, i) => i);
}

function parseChoiceList(header: string[], body: string[][]): ParsedBallots {
  const notes: string[] = [];
  const cols = choiceColumns(header);
  if (cols.length < header.length) {
    const dropped = header.filter((_, i) => !cols.includes(i));
    notes.push(
      `Columns not holding a ranked choice were ignored: ${dropped.join(", ")}.`
    );
  }

  // First pass: collect the candidate names in the order they are first seen,
  // so a run of the same file always numbers the candidates the same way.
  const index = new Map<string, number>();
  const candidates: string[] = [];
  for (const row of body) {
    for (const c of cols) {
      const name = (row[c] ?? "").trim();
      if (!name || index.has(name)) continue;
      index.set(name, candidates.length);
      candidates.push(name);
    }
  }
  if (candidates.length === 0) {
    throw new ImportError("No candidate names were found in the ballot rows.");
  }

  const ballots: Ballots = [];
  let empty = 0;
  let duplicates = 0;
  body.forEach((row) => {
    const out = new Array<number>(candidates.length).fill(0);
    let rank = 0;
    let repeated = false;
    for (const c of cols) {
      const name = (row[c] ?? "").trim();
      if (!name) continue;
      const j = index.get(name)!;
      // A voter who names the same candidate twice keeps the higher place; the
      // second mention is dropped rather than the ballot.
      if (out[j] !== 0) {
        repeated = true;
        continue;
      }
      out[j] = ++rank;
    }
    if (repeated) duplicates++;
    if (rank > 0) ballots.push(out);
    else empty++;
  });

  if (empty) notes.push(`${empty} rows ranked nobody and were dropped.`);
  if (duplicates) {
    notes.push(
      `${duplicates} ballots named the same candidate more than once; the later mentions were dropped and the ranks closed up.`
    );
  }
  notes.push(
    `Read as a choice list: ${cols.length} rank columns, ${candidates.length} distinct names.`
  );
  return { format: "choice-list", candidates, ballots, withdrawn: [], notes };
}
