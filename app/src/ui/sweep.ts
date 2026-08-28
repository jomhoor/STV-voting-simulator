import type { SweepReport, SweepRow } from "../analysis/sweep";

const esc = (s: string) =>
  s.replace(
    /[&<>"]/g,
    (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!
  );

/**
 * The rule-comparison card: the same ballots counted under every quota and
 * tie-breaking rule the engine offers, so the effect of the procedure can be
 * read off rather than argued about.
 */
export function sweepCard(report: SweepReport): string {
  const { rows, baseline, distinctOutcomes, alwaysElected, contested } = report;
  const ran = rows.filter((r) => !r.error);

  const verdict =
    distinctOutcomes <= 1
      ? `<p class="verdict stable">Every one of the ${ran.length} rule combinations elects the same ${alwaysElected.length} people. The choice of quota and tie-break does not change this result.</p>`
      : `<p class="verdict unstable">The ${ran.length} rule combinations produce <strong>${distinctOutcomes}</strong> different sets of winners. ${contested.length} seat${
          contested.length === 1 ? "" : "s"
        } turn on which rule is in force, so the rule has to be fixed before the ballots are opened.</p>`;

  const contestedList = contested.length
    ? `<p class="hint">Elected under some rules but not others: ${contested
        .map((n) => `<span class="pill warn">${esc(n)}</span>`)
        .join(" ")}</p>`
    : "";

  return `<div class="card">
    <h2>If the rule had been different</h2>
    ${verdict}
    ${contestedList}
    <div class="scroll">
      <table class="sweep">
        <thead>
          <tr>
            <th>Quota</th>
            <th>Tie-breaking</th>
            <th class="num">Draws</th>
            <th>Difference from the baseline</th>
          </tr>
        </thead>
        <tbody>${rows.map((r) => sweepRow(r, r === baseline)).join("")}</tbody>
      </table>
    </div>
    <p class="hint">The baseline is the rule selected on the left. A declining
    quota falls as ballots exhaust, which is the reference package's behaviour;
    holding it at its count-1 value is the alternative some procedures write
    down. Draws are ties that neither the first-choice rule nor the Ordered
    ranking could settle, and that the pre-declared seed had to decide.</p>
  </div>`;
}

function sweepRow(row: SweepRow, isBaseline: boolean): string {
  const cls = isBaseline ? ' class="baseline"' : "";

  if (row.error) {
    return `<tr${cls}>
      <td>${esc(row.variant.quotaLabel)}</td>
      <td>${esc(row.variant.tieLabel)}</td>
      <td class="num">—</td>
      <td class="failed">Did not count: ${esc(row.error)}</td>
    </tr>`;
  }

  const diff = isBaseline
    ? '<span class="muted">baseline</span>'
    : row.gained.length === 0 && row.lost.length === 0
      ? '<span class="same">same winners</span>'
      : [
          ...row.lost.map((n) => `<span class="pill out">− ${esc(n)}</span>`),
          ...row.gained.map((n) => `<span class="pill in">+ ${esc(n)}</span>`),
        ].join(" ");

  return `<tr${cls}>
    <td>${esc(row.variant.quotaLabel)}</td>
    <td>${esc(row.variant.tieLabel)}</td>
    <td class="num">${row.draws}</td>
    <td>${diff}</td>
  </tr>`;
}
