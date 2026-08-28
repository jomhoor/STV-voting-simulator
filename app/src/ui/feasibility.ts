import { feasibility } from "../feasibility/check";
import type { FeasibilityReport } from "../feasibility/check";
import { parseCandidateList, parseFloors } from "../feasibility/parse";

export interface FeasibilityState {
  candidateText: string;
  floorText: string;
  withdrawnText: string;
}

const EXAMPLE_CANDIDATES = `# One candidate per line: name, then the categories they declare.
C01: woman, ethnicity-A
C02: woman, ethnicity-A
C03: woman, ethnicity-C, orientation-Y
C04: woman, ethnicity-C, orientation-Y
C05: woman
C06: woman
C07: woman
C08: man, ethnicity-A
C09: man, ethnicity-B
C10: man, ethnicity-B
C11: man, orientation-X
C12: man, orientation-Y
C13: man
C14: man
C15: man`;

const EXAMPLE_FLOORS = `seats: 9
woman: 30%
ethnicity-A: 1
ethnicity-B: 1
ethnicity-C: 2
orientation-Y: 2`;

export function initialFeasibilityState(): FeasibilityState {
  return {
    candidateText: EXAMPLE_CANDIDATES,
    floorText: EXAMPLE_FLOORS,
    withdrawnText: "",
  };
}

/* -------------------------------------------------------------- DOM helper */

type Attrs = Record<string, string | number | boolean>;

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  children: (Node | string)[] = []
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v === undefined) continue;
    if (k === "class") node.className = String(v);
    else if (k === "text") node.textContent = String(v);
    else if (v === true) node.setAttribute(k, "");
    else node.setAttribute(k, String(v));
  }
  for (const c of children) {
    node.append(typeof c === "string" ? document.createTextNode(c) : c);
  }
  return node;
}

const esc = (s: string) =>
  s.replace(
    /[&<>"]/g,
    (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!
  );

/* --------------------------------------------------------------- the panel */

export function mountFeasibilityPanel(
  root: HTMLElement,
  state: FeasibilityState,
  render: (report: FeasibilityReport | null, issues: string[]) => void
): void {
  root.replaceChildren();

  const candidates = h("textarea", {
    rows: 12,
    spellcheck: "false",
    placeholder: "C01: woman, ethnicity-A",
  }) as HTMLTextAreaElement;
  candidates.value = state.candidateText;

  const floors = h("textarea", {
    rows: 7,
    spellcheck: "false",
    placeholder: "seats: 36\nwoman: 30%",
  }) as HTMLTextAreaElement;
  floors.value = state.floorText;

  const withdrawn = h("input", {
    type: "text",
    spellcheck: "false",
    placeholder: "e.g. C04",
  }) as HTMLInputElement;
  withdrawn.value = state.withdrawnText;

  /** Cheap enough to run on every keystroke, so there is no run button. */
  function check(): void {
    const list = parseCandidateList(state.candidateText);
    const spec = parseFloors(state.floorText, list.categories);
    const issues = [...list.errors, ...spec.errors];

    if (issues.length || list.candidates.length === 0) {
      render(null, issues);
      return;
    }

    const known = new Set(list.candidates.map((c) => c.id.toLowerCase()));
    const gone: string[] = [];
    for (const token of state.withdrawnText.split(",")) {
      const want = token.trim();
      if (!want) continue;
      const found = list.candidates.find(
        (c) => c.id.toLowerCase() === want.toLowerCase()
      );
      if (!found) issues.push(`"${want}" is not on the candidate list.`);
      else gone.push(found.id);
    }
    void known;
    if (issues.length) {
      render(null, issues);
      return;
    }

    const report = feasibility({
      candidates: list.candidates,
      seats: spec.seats,
      floors: spec.floors,
      withdrawn: gone,
    });
    report.warnings.unshift(...list.warnings, ...spec.warnings);
    render(report, []);
  }

  candidates.addEventListener("input", () => {
    state.candidateText = candidates.value;
    check();
  });
  floors.addEventListener("input", () => {
    state.floorText = floors.value;
    check();
  });
  withdrawn.addEventListener("input", () => {
    state.withdrawnText = withdrawn.value;
    check();
  });

  root.append(
    h("fieldset", {}, [
      h("legend", { text: "Who is standing" }),
      candidates,
      h("p", {
        class: "hint",
        text: "One per line: the candidate, then every category they belong to. Categories are whatever your rules call them. A candidate in no category can still win an unreserved seat.",
      }),
    ]),
    h("fieldset", {}, [
      h("legend", { text: "What the rules reserve" }),
      floors,
      h("p", {
        class: "hint",
        text: "Seats first, then a floor per category — as a count, or as a percentage, which is turned into the whole number the count will actually use.",
      }),
      h("label", {}, [
        h("span", { class: "lbl", text: "Withdrawn" }),
        withdrawn,
      ]),
    ]),
    h("p", {
      class: "hint",
      text: "Nothing here needs ballots. This is a question about the people standing and the rules proposed, and it is answerable before either is final.",
    })
  );

  check();
}

/* -------------------------------------------------------------- the report */

export function feasibilityCard(
  report: FeasibilityReport | null,
  issues: string[]
): string {
  if (!report) {
    return `<div class="card">
      <h2>Feasibility</h2>
      ${
        issues.length
          ? issues.map((m) => `<p class="note error">${esc(m)}</p>`).join("")
          : `<p class="lede">Describe the candidates and the floors on the left.</p>`
      }
    </div>`;
  }

  const verdict = report.feasible
    ? `<p class="verdict stable">These floors can be met. ${
        report.totalFloors
      } of ${report.seats} seats are reserved and <strong>${
        report.freeSeats
      }</strong> are open to the field.</p>`
    : `<p class="verdict unstable">These floors cannot all be met.</p>`;

  const violation = report.violation
    ? `<div class="violation">
        <p class="label">Why addition does not catch this</p>
        <p><strong>${report.violation.categories
          .map(esc)
          .join(" and ")}</strong> need ${
          report.violation.need
        } seats between them, but only ${
          report.violation.available
        } candidates qualify for any of them. One person can fill only one reserved seat.</p>
        ${
          report.violation.shared.length
            ? `<p class="hint">Counted twice by eye: ${report.violation.shared
                .map((s) => `<span class="pill warn">${esc(s)}</span>`)
                .join(" ")}</p>`
            : ""
        }
        <p class="hint">Lower one of those floors by ${
          report.violation.need - report.violation.available
        }, or find a candidate who qualifies for one of them and not the other.</p>
      </div>`
    : "";

  const rows = report.categories
    .map((c) => {
      const tight = c.floor > 0 && c.headroom === c.floor;
      return `<tr>
        <td>${esc(c.name)}</td>
        <td class="num">${c.floor}</td>
        <td class="num">${c.standing}</td>
        <td class="num">${report.feasible ? c.headroom : "—"}</td>
        <td>${
          !report.feasible
            ? ""
            : tight
              ? '<span class="pill out">binds</span>'
              : `<span class="muted">room for ${c.headroom - c.floor} more</span>`
        }</td>
      </tr>`;
    })
    .join("");

  const declared = Object.entries(report.assignment);
  const assignment = declared.length
    ? `<details class="fold">
        <summary>The declaration list (${declared.length} reserved seats)</summary>
        <p class="hint">Each of these candidates declares exactly one category,
        published with the candidate list before ballots open. Everyone not
        listed declares nothing and competes for the ${report.freeSeats} open seats.</p>
        <div class="scroll"><table>
          <thead><tr><th class="left">Candidate</th><th class="left">Declares</th></tr></thead>
          <tbody>${declared
            .sort(([a], [b]) => a.localeCompare(b))
            .map(
              ([id, cat]) =>
                `<tr><td>${esc(id)}</td><td>${esc(cat)}</td></tr>`
            )
            .join("")}</tbody>
        </table></div>
      </details>`
    : "";

  return `<div class="card">
    <h2>Feasibility</h2>
    ${verdict}
    <dl class="stats">
      <div><dt>Seats</dt><dd>${report.seats}</dd></div>
      <div><dt>Standing</dt><dd>${report.standing}</dd></div>
      <div><dt>Reserved</dt><dd>${report.totalFloors}</dd></div>
      <div><dt>Open</dt><dd class="${
        report.freeSeats <= 0 ? "alarm" : ""
      }">${report.freeSeats}</dd></div>
    </dl>
    ${report.errors.map((m) => `<p class="note error">${esc(m)}</p>`).join("")}
    ${violation}
    ${report.warnings.map((m) => `<p class="note warning">${esc(m)}</p>`).join("")}
    <div class="scroll"><table>
      <thead><tr>
        <th class="left">Category</th><th class="num">Floor</th>
        <th class="num">Standing</th><th class="num">Could be</th><th></th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    <p class="hint"><strong>Could be</strong> is the largest floor that category
    could carry with the others left as they are. Where it equals the floor, that
    constraint binds: it is the one that fails first if anyone withdraws.</p>
    ${assignment}
  </div>`;
}
