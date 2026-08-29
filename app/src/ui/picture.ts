import type { BallotPicture } from "../analysis/picture";

/**
 * The ballots, before the count.
 *
 * A configuration is a set of weights, and weights are not a prediction. This
 * card exists so the electorate can be checked against what is actually known
 * about the organisation — and corrected — before a result is read as if it
 * meant something.
 */

const esc = (s: string) =>
  s.replace(
    /[&<>"]/g,
    (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!
  );

const pct = (x: number) => `${x.toFixed(1)}%`;

/** Colour a cell by how much of the row it holds, so the shape reads at a glance. */
const heat = (share: number) =>
  share <= 0
    ? ""
    : ` style="background:color-mix(in srgb, var(--elected) ${Math.min(
        100,
        Math.round(share)
      )}%, transparent)"`;

export function pictureCard(p: BallotPicture, groupColor: (i: number) => string): string {
  const rows = p.groups
    .map((g, i) => {
      const drift = g.index - 1;
      const verdict =
        g.voters === 0
          ? '<span class="muted">no voters</span>'
          : Math.abs(drift) < 0.05
            ? '<span class="muted">in line with its size</span>'
            : drift > 0
              ? `<span class="pill">draws ${pct(drift * 100)} more than its size</span>`
              : `<span class="pill out">${pct(-drift * 100)} short of its size</span>`;
      return `<tr>
        <td><span class="chip" style="background:${groupColor(i)}"></span> ${esc(g.name)}</td>
        <td class="num">${g.voters}</td>
        <td class="num">${pct(g.votersPct)}</td>
        <td class="num">${g.firstPrefs}</td>
        <td class="num">${pct(g.firstPrefsPct)}</td>
        <td class="num">${pct(g.ownFirstPct)}</td>
        <td>${verdict}</td>
      </tr>`;
    })
    .join("");

  const flowHead = p.groups
    .map(
      (g, j) =>
        `<th class="num" title="${esc(g.name)}'s candidates"><span class="chip" style="background:${groupColor(j)}"></span></th>`
    )
    .join("");

  const flowRows = p.groups
    .map(
      (g, i) =>
        `<tr><th class="left"><span class="chip" style="background:${groupColor(i)}"></span> ${esc(
          g.name
        )}</th>${p.flow[i]
          .map(
            (share, j) =>
              `<td class="num${i === j ? " diag" : ""}"${heat(share)}>${
                share === 0 ? "·" : pct(share)
              }</td>`
          )
          .join("")}</tr>`
    )
    .join("");

  const strongest = p.strongest
    .map(
      (c) =>
        `<tr><td>${esc(c.name)}</td><td>${esc(c.group)}</td><td class="num">${
          c.firstPrefs
        }</td><td class="num">${c.mentions}</td><td class="num">${
          c.meanRank ? c.meanRank.toFixed(1) : "—"
        }</td></tr>`
    )
    .join("");

  return `<div class="card">
    <h2>What the ballots look like</h2>
    <p class="lede">Everything here is measured from the ballots that were just
    generated, not repeated back from the settings. If it does not resemble the
    organisation you are modelling, the settings are wrong — change them and run
    again before reading any result.</p>

    <dl class="stats">
      <div><dt>Voters</dt><dd>${p.voters}</dd></div>
      <div><dt>Candidates</dt><dd>${p.candidates}</dd></div>
      <div><dt>Preferences per ballot</dt><dd>${p.meanDepth.toFixed(1)}</dd></div>
      <div><dt>First preferences crossing a group line</dt><dd>${pct(
        p.crossoverPct
      )}</dd></div>
      <div><dt>Ballots that never leave their own group</dt><dd class="${
        p.insularPct > 90 ? "alarm" : ""
      }">${pct(p.insularPct)}</dd></div>
      <div><dt>Candidates nobody ranked</dt><dd class="${
        p.neverRanked > 0 ? "alarm" : ""
      }">${p.neverRanked}</dd></div>
    </dl>

    <div class="scroll"><table>
      <thead><tr>
        <th class="left">Group</th>
        <th class="num">Voters</th><th class="num">of electorate</th>
        <th class="num">1st prefs</th><th class="num">of all 1sts</th>
        <th class="num">own first</th><th></th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    <p class="hint"><strong>Own first</strong> is the share of a group's voters
    who put one of its own candidates top. This is the loyalty the ballots
    actually show, and it is the number to compare against what you know — not
    the partisanship weight you typed, which is a pull on a score and not a
    percentage of anybody.</p>

    <h3>Where the first preferences went</h3>
    <div class="scroll"><table class="matrix">
      <thead><tr><th class="corner"></th>${flowHead}</tr></thead>
      <tbody>${flowRows}</tbody>
    </table></div>
    <p class="hint">Each row is a group's voters; each column is whose candidate
    they put first. Rows sum to 100% of the voters in that group who ranked
    anyone. The diagonal is loyalty; everything off it is the crossing that the
    affinity matrix was set to produce.</p>

    <h3>Who the ballots favour</h3>
    <div class="scroll"><table>
      <thead><tr>
        <th class="left">Candidate</th><th class="left">Group</th>
        <th class="num">1st prefs</th><th class="num">mentions</th>
        <th class="num">mean rank</th>
      </tr></thead>
      <tbody>${strongest}</tbody>
    </table></div>
    ${
      p.weakest.length
        ? `<p class="note warning">${p.weakest.length} candidates got no first
           preference at all${
             p.neverRanked > 0
               ? `, and ${p.neverRanked} were not ranked anywhere by anyone`
               : ""
           }. With a short ballot that is ordinary; with a long one it means the
           field is larger than the electorate can meaningfully rank.</p>`
        : ""
    }
  </div>`;
}
