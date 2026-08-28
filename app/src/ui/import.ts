import { checkImport, resolveWithdrawn } from "../import/check";
import { parseGroupPlan } from "../import/groups";
import type { GroupPlan } from "../import/groups";
import { ImportError, parseBallots } from "../import/parse";
import type { ParsedBallots } from "../import/parse";
import type { Group, TieMethod } from "../stv/types";

/** Everything the imported-ballot mode needs, kept between re-renders. */
export interface ImportState {
  text: string;
  fileName?: string;
  parsed?: ParsedBallots;
  parseError?: string;
  seats: number;
  tieMethod: TieMethod;
  tieSeed: number;
  groupText: string;
  /** Withdrawn candidates, by name, comma separated. */
  withdrawnText: string;
  /** Whether the reader may still seed the field from the file. */
  withdrawnTouched?: boolean;
  /** Accept a ballot up to its last good preference instead of rejecting it. */
  invalidPartial: boolean;
}

export function initialImportState(): ImportState {
  return {
    text: "",
    seats: 12,
    tieMethod: "o",
    tieSeed: 1234,
    groupText: "",
    withdrawnText: "",
    invalidPartial: true,
  };
}

export interface ImportRun {
  parsed: ParsedBallots;
  groups: Group[];
  plan: GroupPlan;
  /** Candidate indices withdrawn before the count. */
  withdrawn: number[];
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

const field = (labelText: string, control: HTMLElement) =>
  h("label", {}, [h("span", { class: "lbl", text: labelText }), control]);

const SAMPLE = `4 2
1 4 1 3 2 0
1 2 1 0
1 1 4 0
1 4 3 2 0
0
"Adam"
"Basil"
"Charlotte"
"Donald"
"Example council"
`;

/* --------------------------------------------------------------- the panel */

export interface ImportPanel {
  sync(): void;
}

export function mountImportPanel(
  root: HTMLElement,
  state: ImportState,
  onRun: (run: ImportRun | null) => void
): ImportPanel {
  root.replaceChildren();

  const summary = h("div", { class: "import-summary" });
  const issueBox = h("div", { class: "issues" });
  const runButton = h("button", { class: "primary", type: "button" }, [
    "Count these ballots",
  ]) as HTMLButtonElement;

  const textarea = h("textarea", {
    rows: 8,
    spellcheck: "false",
    placeholder:
      "Paste a BLT file, or a CSV of rankings, or load a file below.",
  }) as HTMLTextAreaElement;
  textarea.value = state.text;

  const fileInput = h("input", {
    type: "file",
    accept: ".blt,.csv,.txt,.tsv,text/plain,text/csv",
  }) as HTMLInputElement;

  const seats = h("input", { type: "number", min: 1 }) as HTMLInputElement;
  const tieSeed = h("input", { type: "number" }) as HTMLInputElement;
  const tieMethod = h("select", {}, [
    h("option", { value: "o", text: "Ordered only" }),
    h("option", { value: "f", text: "Forwards, then Ordered" }),
    h("option", { value: "b", text: "Backwards, then Ordered" }),
  ]) as HTMLSelectElement;

  const groupText = h("textarea", {
    rows: 4,
    spellcheck: "false",
    placeholder: "Women (10): A01, A02\nMinority bloc (2): B01, B02",
  }) as HTMLTextAreaElement;
  groupText.value = state.groupText;

  const withdrawnField = h("input", {
    type: "text",
    spellcheck: "false",
    placeholder: "e.g. A03, B11",
  }) as HTMLInputElement;
  withdrawnField.value = state.withdrawnText;

  const partial = h("input", { type: "checkbox" }) as HTMLInputElement;
  partial.checked = state.invalidPartial;

  /** Re-read the pasted text; the parse is cheap enough to do on every edit. */
  function reparse(): void {
    state.parsed = undefined;
    state.parseError = undefined;
    if (!state.text.trim()) {
      sync();
      return;
    }
    try {
      state.parsed = parseBallots(state.text);
      if (state.parsed.seats) state.seats = state.parsed.seats;
      // A BLT file declares its own withdrawals; take them unless the field has
      // been edited by hand, in which case the hand wins.
      if (!state.withdrawnTouched) {
        state.withdrawnText = state.parsed.withdrawn
          .map((c) => state.parsed!.candidates[c])
          .join(", ");
        withdrawnField.value = state.withdrawnText;
      }
    } catch (err) {
      state.parseError =
        err instanceof ImportError || err instanceof Error
          ? err.message
          : String(err);
    }
    sync();
  }

  function plan(): GroupPlan | null {
    if (!state.parsed) return null;
    return parseGroupPlan(state.groupText, state.parsed.candidates);
  }

  function sync(): void {
    const parsed = state.parsed;
    const p = plan();

    const w = parsed
      ? resolveWithdrawn(state.withdrawnText, parsed.candidates)
      : { withdrawn: [], errors: [] };

    seats.value = String(state.seats);
    tieSeed.value = String(state.tieSeed);
    tieMethod.value = state.tieMethod;
    partial.checked = state.invalidPartial;

    // --- what was read ----------------------------------------------------
    summary.replaceChildren();
    if (parsed) {
      const label = {
        blt: "BLT (OpaVote / OpenSTV)",
        "rank-grid": "CSV rank grid",
        "choice-list": "CSV choice list",
      }[parsed.format];
      summary.append(
        h("dl", { class: "stats" }, [
          h("div", {}, [
            h("dt", { text: "Format" }),
            h("dd", { text: label }),
          ]),
          h("div", {}, [
            h("dt", { text: "Ballots" }),
            h("dd", { text: String(parsed.ballots.length) }),
          ]),
          h("div", {}, [
            h("dt", { text: "Candidates" }),
            h("dd", { text: String(parsed.candidates.length) }),
          ]),
        ])
      );
      if (parsed.title) {
        summary.append(h("p", { class: "hint", text: parsed.title }));
      }
      summary.append(
        h("details", {}, [
          h("summary", {
            text: `Candidates read (${parsed.candidates.length})`,
          }),
          h("p", { class: "hint", text: parsed.candidates.join(" · ") }),
        ])
      );
      if (p && p.unassigned.length && p.groups.length) {
        summary.append(
          h("p", {
            class: "hint",
            text: `${p.unassigned.length} candidates are in no group; they compete for the unreserved seats only.`,
          })
        );
      }
    }

    // --- problems ---------------------------------------------------------
    const { errors, warnings } = checkImport({
      parsed,
      parseError: state.parseError,
      seats: state.seats,
      plan: p ?? undefined,
      withdrawn: w.withdrawn,
      withdrawnErrors: w.errors,
    });

    issueBox.replaceChildren(
      ...errors.map((m) => h("p", { class: "note error", text: m })),
      ...warnings.map((m) => h("p", { class: "note warning", text: m }))
    );

    const blocked = errors.length > 0 || !parsed;
    runButton.disabled = blocked;
    runButton.textContent = !parsed
      ? "Load some ballots"
      : blocked
        ? "Fix the errors above"
        : "Count these ballots";
  }

  /* --------------------------------------------------------------- wiring */

  textarea.addEventListener("input", () => {
    state.text = textarea.value;
    state.fileName = undefined;
    reparse();
  });

  fileInput.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    state.text = await file.text();
    state.fileName = file.name;
    textarea.value = state.text;
    reparse();
  });

  const sampleBtn = h("button", { type: "button" }, ["Load an example"]);
  sampleBtn.addEventListener("click", () => {
    state.text = SAMPLE;
    textarea.value = SAMPLE;
    reparse();
  });

  const clearBtn = h("button", { type: "button" }, ["Clear"]);
  clearBtn.addEventListener("click", () => {
    state.text = "";
    textarea.value = "";
    onRun(null);
    reparse();
  });

  seats.addEventListener("input", () => {
    state.seats = Math.max(1, Math.round(Number(seats.value) || 1));
    sync();
  });
  tieSeed.addEventListener("input", () => {
    state.tieSeed = Math.round(Number(tieSeed.value) || 0);
    sync();
  });
  tieMethod.addEventListener("change", () => {
    const v = tieMethod.value;
    state.tieMethod = v === "b" || v === "f" ? v : "o";
    sync();
  });
  withdrawnField.addEventListener("input", () => {
    state.withdrawnText = withdrawnField.value;
    state.withdrawnTouched = true;
    sync();
  });
  groupText.addEventListener("input", () => {
    state.groupText = groupText.value;
    sync();
  });
  partial.addEventListener("change", () => {
    state.invalidPartial = partial.checked;
    sync();
  });

  runButton.addEventListener("click", () => {
    const p = plan();
    if (!state.parsed || !p) return;
    const { withdrawn } = resolveWithdrawn(
      state.withdrawnText,
      state.parsed.candidates
    );
    onRun({ parsed: state.parsed, groups: p.groups, plan: p, withdrawn });
  });

  /* ---------------------------------------------------------------- layout */

  root.append(
    h("fieldset", {}, [
      h("legend", { text: "Ballots cast" }),
      textarea,
      h("div", { class: "btn-row" }, [sampleBtn, clearBtn]),
      field("Or load a file", fileInput),
      h("p", {
        class: "hint",
        text: "BLT files from OpaVote and OpenSTV are read whole, seats and names included. A CSV is read either as one column per candidate holding ranks, or one column per rank holding names.",
      }),
      summary,
    ]),
    h("fieldset", {}, [
      h("legend", { text: "Count" }),
      h("div", { class: "grid-2" }, [
        field("Seats", seats),
        field("Draw seed", tieSeed),
      ]),
      field("Tie-breaking", tieMethod),
      field("Withdrawn candidates", withdrawnField),
      h("p", {
        class: "hint",
        text: "Someone who withdrew after nomination. Their preferences are struck from every ballot and the ones behind them move up, so the count runs as though they had never stood. A BLT file's own withdrawals are filled in here automatically.",
      }),
      h("label", { class: "check" }, [
        partial,
        h("span", { text: "Count a broken ballot up to its last good rank" }),
      ]),
    ]),
    h("fieldset", {}, [
      h("legend", { text: "Reserved seats (optional)" }),
      groupText,
      h("p", {
        class: "hint",
        text: "One group per line: the name, the seat floor in brackets, then its candidates. Leave it empty for an ordinary count. A candidate can appear in only one group.",
      }),
    ]),
    issueBox,
    runButton
  );

  reparse();
  return { sync };
}
