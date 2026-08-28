import type { StvResult, TieResolution } from "../stv/types";
import type { Electorate, SimConfig } from "../sim/generate";

const esc = (s: string) =>
  s.replace(
    /[&<>"]/g,
    (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!
  );

const fmt = (x: number, d = 3) =>
  Math.abs(x) < 5e-10 ? "0" : x.toFixed(d).replace(/\.?0+$/, "");

/** Plain-English gloss of the tie-break labels used by the vote package. */
const RESOLUTION_TEXT: Record<TieResolution, string> = {
  f: "Forwards: settled at the earliest count where they differed.",
  b: "Backwards: settled at the latest count where they differed.",
  fo: "Forwards failed; the Ordered ranking settled it.",
  bo: "Backwards failed; the Ordered ranking settled it.",
  fos: "Forwards and Ordered both failed; settled by the pre-declared random draw.",
  bos: "Backwards and Ordered both failed; settled by the pre-declared random draw.",
  o: "The Ordered ranking settled it.",
  os: "Ordered could not separate them; settled by the pre-declared random draw.",
};

export function renderResults(
  root: HTMLElement,
  result: StvResult,
  electorate: Electorate,
  config: SimConfig,
  tieSeed: number,
  tieMethod: "f" | "b" | "o"
): void {
  root.innerHTML = [
    outcomeCard(result, electorate, config),
    tieBreakCard(result, tieSeed, tieMethod),
    constraintCard(result),
    orderedCard(result, electorate),
    countCard(result, electorate),
  ].join("");
}

export function renderError(root: HTMLElement, message: string): void {
  root.innerHTML = `<div class="card"><div class="error">${esc(
    message
  )}</div></div>`;
}

/* ------------------------------------------------------------------ outcome */

function outcomeCard(
  result: StvResult,
  electorate: Electorate,
  config: SimConfig
): string {
  const groupName = (c: number) =>
    electorate.groups[electorate.candidateGroup[c]]?.name ?? "—";

  const winners = result.elected
    .map(
      (c, i) => `<li>
        <span class="seq">${i + 1}</span>
        <span class="who">${esc(result.candidates[c])}</span>
        <span class="badge">${esc(groupName(c))}</span>
      </li>`
    )
    .join("");

  const floors = electorate.groups
    .map((g) => {
      const won = result.seatsByGroup[g.id] ?? 0;
      const pct = config.seats ? Math.round((won / config.seats) * 100) : 0;
      const met = won >= g.minSeats;
      const width = config.seats ? (won / config.seats) * 100 : 0;
      return `<div class="floor">
        <strong>${esc(g.name)}</strong>
        <span class="value">${won} / ${config.seats} seats &middot; ${pct}%</span>
        <div class="bar"><span class="${
          met ? "" : "short"
        }" style="width:${width}%"></span></div>
        <span class="hint" style="grid-column:1/-1">${
          g.minSeats === 0
            ? `No seats reserved — all ${won} won on votes.`
            : `Floor ${g.minSeats} (${Math.round(
                (g.minSeats / config.seats) * 100
              )}% of seats) — ${
                met
                  ? won > g.minSeats
                    ? `met, plus ${won - g.minSeats} more won on votes`
                    : "met exactly, so the floor is what carried them"
                  : "<strong>NOT MET</strong>"
              }`
        }</span>
      </div>`;
    })
    .join("");

  return `<div class="card">
    <h2>Outcome</h2>
    <dl class="stats">
      <div><dt>Valid ballots</dt><dd>${result.validBallots}</dd></div>
      ${
        result.invalidBallots.length
          ? `<div><dt>Rejected</dt><dd style="color:var(--eliminated)">${result.invalidBallots.length}</dd></div>`
          : ""
      }
      <div><dt>Candidates</dt><dd>${
        result.withdrawn.length
          ? `${result.candidates.length - result.withdrawn.length} <span class="of">of ${result.candidates.length}</span>`
          : result.candidates.length
      }</dd></div>
      <div><dt>Seats</dt><dd>${config.seats}</dd></div>
      <div><dt>Counts</dt><dd>${result.counts.length}</dd></div>
      <div><dt>Opening quota</dt><dd>${fmt(result.quotaAtStart, 2)}</dd></div>
      <div><dt>Ties broken</dt><dd>${result.ties.length}</dd></div>
    </dl>
    ${
      result.withdrawn.length
        ? `<p class="note warning">Withdrawn before the count: ${result.withdrawn
            .map((c) => esc(result.candidates[c]))
            .join(
              ", "
            )}. Their preferences were struck from every ballot and the ones behind them closed up.${
            result.emptiedByWithdrawal
              ? ` ${result.emptiedByWithdrawal} ballots were left ranking nobody.`
              : ""
          }</p>`
        : ""
    }
    <p class="lede">Elected, in the order the seats were filled.</p>
    <ul class="winners">${winners}</ul>
    <h2 style="margin-top:1.2rem">Reserved seats</h2>
    <div class="floors">${floors}</div>
  </div>`;
}

/* --------------------------------------------------------------- tie-breaks */

function tieBreakCard(
  result: StvResult,
  tieSeed: number,
  tieMethod: "f" | "b" | "o"
): string {
  const methodName =
    tieMethod === "f"
      ? "Forwards tie-breaking, then the Ordered method"
      : tieMethod === "b"
        ? "Backwards tie-breaking, then the Ordered method"
        : "the Ordered method";

  // A tie can run to dozens of candidates — every candidate on zero votes is
  // tied with every other — so name only a few and count the rest.
  const SHOWN = 4;
  const rows = result.ties
    .map((t) => {
      const others = t.tied.filter((c) => c !== t.chosen);
      const shown = others
        .slice(0, SHOWN)
        .map((c) => esc(result.candidates[c]))
        .join(", ");
      const rest = others.length - SHOWN;
      return `<tr>
      <td>${t.count}</td>
      <td class="left">${t.purpose === "election" ? "Elect" : "Eliminate"}</td>
      <td class="left"><strong>${esc(result.candidates[t.chosen])}</strong></td>
      <td>${t.tied.length}</td>
      <td class="left">${shown}${rest > 0 ? ` +${rest} more` : ""}</td>
      <td class="left"><span class="tag">${t.resolution}</span></td>
      <td class="left">${esc(RESOLUTION_TEXT[t.resolution])}</td>
    </tr>`;
    })
    .join("");

  const sampledCount = result.ties.filter((t) =>
    t.resolution.endsWith("s")
  ).length;

  const body = result.ties.length
    ? `<div class="scroll" style="max-height:40vh">
        <table>
          <thead><tr>
            <th>Count</th><th class="left">For</th><th class="left">Chosen</th>
            <th>Tied</th><th class="left">Tied with</th>
            <th class="left">Rule</th><th class="left">How it resolved</th>
          </tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <p class="hint">${result.ties.length} tie${
        result.ties.length === 1 ? "" : "s"
      } broken; ${sampledCount} needed the random draw.</p>`
    : `<p class="hint">No ties arose in this count.</p>`;

  return `<div class="card">
    <h2>Tie-breaking rule</h2>
    <p class="lede">
      Fixed <strong>before</strong> any ballot is counted: ${methodName},
      then a draw from seed
      <span class="tag">${tieSeed}</span>. Publish these two settings up front
      and the whole count is reproducible — nobody can steer a tie after seeing
      the ballots.
    </p>
    ${body}
  </div>`;
}

/* -------------------------------------------------------------- constraints */

function constraintCard(result: StvResult): string {
  if (!result.constraints.length) {
    return `<div class="card">
      <h2>Reserved-seat interventions</h2>
      <p class="hint">
        None. The floors were satisfied by the votes alone, so the count ran
        exactly as unconstrained STV would have.
      </p>
    </div>`;
  }
  const items = result.constraints
    .map(
      (e) =>
        `<li><span class="where">count ${e.count}</span>${esc(e.message)}</li>`
    )
    .join("");
  return `<div class="card">
    <h2>Reserved-seat interventions</h2>
    <p class="lede">
      Every point where a floor changed what would otherwise have happened.
    </p>
    <ul class="notes">${items}</ul>
  </div>`;
}

/* ------------------------------------------------------------------ ordered */

function orderedCard(result: StvResult, electorate: Electorate): string {
  const { rank, sampled, prefCounts } = result.orderedRanking;
  const M = result.candidates.length;
  const depth = Math.min(6, M);

  // Strongest first, i.e. descending rank.
  const order = Array.from({ length: M }, (_, i) => i).sort(
    (a, b) => rank[b] - rank[a]
  );

  const head = Array.from(
    { length: depth },
    (_, p) => `<th>${p + 1}${["st", "nd", "rd"][p] ?? "th"}</th>`
  ).join("");

  const rows = order
    .map((c) => {
      const cells = Array.from({ length: depth }, (_, p) => {
        const n = prefCounts[c][p];
        return `<td class="${n === 0 ? "zero" : ""}">${n}</td>`;
      }).join("");
      return `<tr>
        <th class="name left">${esc(result.candidates[c])}</th>
        <td class="left"><span class="badge">${esc(
          electorate.groups[electorate.candidateGroup[c]]?.name ?? "—"
        )}</span></td>
        <td>${rank[c]}</td>
        <td class="left">${sampled[c] ? '<span class="tag">draw</span>' : ""}</td>
        ${cells}
      </tr>`;
    })
    .join("");

  const nSampled = sampled.filter(Boolean).length;

  return `<div class="card">
    <h2>Ordered tie-break ranking</h2>
    <p class="lede">
      Computed from the ballots once, before the count starts, and never revised
      as candidates come and go. Candidates are ordered by their number of first
      preferences, ties by second preferences, then third, and so on. Rank 1 is
      the weakest — first out when the Ordered method has to decide. Any
      candidates still level after every preference level are separated by the
      seeded draw and marked <span class="tag">draw</span>.
      ${
        nSampled
          ? `<br /><strong>${nSampled}</strong> candidates needed the draw here — typical when many candidates attract no preferences at all.`
          : ""
      }
    </p>
    <div class="scroll" style="max-height:45vh">
      <table>
        <thead><tr>
          <th class="left">Candidate</th><th class="left">Group</th>
          <th>Rank</th><th class="left">Drawn</th>${head}
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <p class="hint">Numbered columns are how many ballots gave that candidate that preference.</p>
  </div>`;
}

/* ------------------------------------------------------------- count tables */

function countCard(result: StvResult, electorate: Electorate): string {
  const M = result.candidates.length;
  const counts = result.counts;

  // A candidate is "gone" from the count after the one that removed them.
  const removedAt = new Array<number>(M).fill(Infinity);
  counts.forEach((row) => {
    if (row.elected !== null) removedAt[row.elected] = row.count;
    if (row.eliminated !== null) removedAt[row.eliminated] = row.count;
  });

  // Show candidates in the order the count disposed of them: elected first,
  // then those eliminated latest (the ones who stayed in contention longest).
  const order = Array.from({ length: M }, (_, i) => i).sort((a, b) => {
    const ea = result.elected.indexOf(a);
    const eb = result.elected.indexOf(b);
    if (ea !== -1 || eb !== -1) {
      if (ea !== -1 && eb !== -1) return ea - eb;
      return ea !== -1 ? -1 : 1;
    }
    return removedAt[b] - removedAt[a];
  });

  const head = counts
    .map((c) => `<th>${c.count}</th>`)
    .join("");

  const quotaRow = `<tr class="quota-row">
    <th class="name left">Quota</th>
    <td class="left"></td>
    ${counts.map((c) => `<td>${fmt(c.quota, 2)}</td>`).join("")}
  </tr>`;

  const rows = order
    .map((c) => {
      const cells = counts
        .map((row) => {
          if (row.count > removedAt[c]) return `<td class="out"></td>`;
          const cls =
            row.elected === c
              ? "cell-elected"
              : row.eliminated === c
                ? "cell-eliminated"
                : row.votes[c] === 0
                  ? "zero"
                  : "";
          return `<td class="${cls}">${fmt(row.votes[c], 2)}</td>`;
        })
        .join("");
      const status =
        result.elected.includes(c)
          ? `<span class="badge" style="color:var(--elected);border-color:var(--elected)">elected</span>`
          : `<span class="badge">${esc(
              electorate.groups[electorate.candidateGroup[c]]?.name ?? "—"
            )}</span>`;
      return `<tr>
        <th class="name left">${esc(result.candidates[c])}</th>
        <td class="left">${status}</td>
        ${cells}
      </tr>`;
    })
    .join("");

  return `<div class="card">
    <h2>Count by count</h2>
    <p class="lede">
      Each column is one count. Green marks the candidate elected at that count,
      red the one eliminated; hatched cells are counts the candidate had already
      left. The quota falls as ballots exhaust, which is what lets the last
      seats be filled on a real quota rather than by default.
    </p>
    <div class="scroll">
      <table>
        <thead><tr>
          <th class="left">Candidate</th><th class="left">Status</th>${head}
        </tr></thead>
        <tbody>${quotaRow}${rows}</tbody>
      </table>
    </div>
  </div>`;
}
