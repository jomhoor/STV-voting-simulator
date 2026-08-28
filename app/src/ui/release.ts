import { sha256Hex, toBlt, uniqueness } from "../export/release";
import { parseBallots } from "../import/parse";
import type { Ballots } from "../stv/types";

export interface ReleaseInfo {
  ballots: Ballots;
  candidates: string[];
  seats: number;
  title: string;
  provenance: string[];
  /** Withdrawn candidates, recorded in the file so a re-count agrees. */
  withdrawn?: number[];
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

/** How much of the file to show inline. The whole of it is still downloaded. */
const PREVIEW = 20000;

/**
 * The publication card: the ballot file that goes out with the result, its
 * hash, and — stated before the download rather than after it — how many of
 * those ballots are unique enough to identify the person who cast them.
 */
export function mountReleaseCard(
  root: HTMLElement,
  info: ReleaseInfo
): HTMLElement {
  // The ballots are published exactly as cast, with the withdrawals recorded
  // alongside them: a reader has to be able to see what was struck, not receive
  // a file already quietly rewritten.
  const file = toBlt(info.ballots, info.candidates, {
    seats: info.seats,
    title: info.title,
    provenance: info.provenance,
    withdrawn: info.withdrawn,
  });
  const u = uniqueness(info.ballots);

  const lineCount = file.split("\n").length;
  const truncated = file.length > PREVIEW;
  const escaped = file
    .slice(0, PREVIEW)
    .replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);

  const card = document.createElement("div");
  card.className = "card";
  card.innerHTML = `
    <h2>Publish the ballots</h2>
    <p class="lede">The ballots in canonical form: identical ballots merged and
    given a weight, then sorted by preference list. The order the ballots
    arrived in is not hidden — it is absent, so two people counting this
    election produce byte-identical files.</p>
    <dl class="stats">
      <div><dt>Ballots</dt><dd>${u.ballots}</dd></div>
      <div><dt>Distinct</dt><dd>${u.distinct}</dd></div>
      <div><dt>Cast by one voter alone</dt><dd class="${
        u.uniqueShare > 0.5 ? "alarm" : ""
      }">${pct(u.uniqueShare)}</dd></div>
      <div><dt>Largest identical group</dt><dd>${u.largestGroup}</dd></div>
    </dl>
    <p class="note ${u.uniqueShare > 0.5 ? "error" : "warning"}">${
      u.uniqueShare > 0.5
        ? `${pct(
            u.uniqueShare
          )} of these ballots were cast by exactly one voter. Each is a fingerprint: anyone who can guess how a person ranks can find them in this file. Publishing it is publishing how identifiable people voted.`
        : `${pct(
            u.uniqueShare
          )} of these ballots were cast by exactly one voter, and each of those is a fingerprint. Read this figure before releasing the file.`
    }</p>
    <div class="btn-row">
      <button type="button" class="primary" data-act="download">Download the ballot file</button>
      <button type="button" data-act="copy">Copy the hash</button>
      <button type="button" data-act="verify">Re-read and re-count it</button>
    </div>
    <p class="hint mono-hash">sha256 <span data-hash>computing…</span></p>
    <p class="hint" data-verdict></p>
    <details class="fold">
      <summary>The file itself (${lineCount} lines)</summary>
      ${
        truncated
          ? `<p class="note warning">Only the first ${PREVIEW} characters are
             shown here. The download and the hash cover the whole file.</p>`
          : ""
      }
      <pre class="release">${escaped}</pre>
    </details>
    <p class="hint">Anyone can drop this file into the <strong>Ballots
    cast</strong> tab and re-run the count — under the published rules, or under
    every other rule, to see for themselves which seats the procedure decided.
    Publish its hash at the close of voting, before the tie-break seed is
    revealed.</p>`;

  const hashEl = card.querySelector("[data-hash]") as HTMLElement;
  const verdict = card.querySelector("[data-verdict]") as HTMLElement;
  let hash = "";
  sha256Hex(file).then((h) => {
    hash = h;
    hashEl.textContent = h;
  });

  card.addEventListener("click", (event) => {
    const act = (event.target as HTMLElement).closest("[data-act]");
    if (!act) return;
    const which = act.getAttribute("data-act");

    if (which === "download") {
      const blob = new Blob([file], { type: "text/plain" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${info.title.replace(/[^\w-]+/g, "-") || "ballots"}.blt`;
      a.click();
      // Revoking immediately cancels the download in some browsers, which is
      // silent and looks like a broken button.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    }

    if (which === "copy" && hash) {
      navigator.clipboard?.writeText(hash);
      verdict.textContent = "Hash copied.";
    }

    if (which === "verify") {
      // The published file has to be readable by the reader the public will
      // use, which is this one. Proving that here is cheap and catches an
      // export that only round-trips in theory.
      try {
        const back = parseBallots(file);
        const same =
          back.candidates.length === info.candidates.length &&
          back.ballots.length === u.ballots;
        verdict.textContent = same
          ? `Re-read cleanly: ${back.ballots.length} ballots, ${back.candidates.length} candidates, ${back.seats} seats. Load it in the Ballots cast tab to re-run the count.`
          : `Re-read gave ${back.ballots.length} ballots and ${back.candidates.length} candidates, which does not match. Do not publish this file.`;
        verdict.className = same ? "hint" : "note error";
      } catch (err) {
        verdict.className = "note error";
        verdict.textContent = `The published file does not read back: ${
          err instanceof Error ? err.message : String(err)
        }`;
      }
    }
  });

  root.append(card);
  return card;
}
