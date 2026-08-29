import type { AppState } from "../config/model";
import {
  addGroup,
  allocatedCandidates,
  affinityPercent,
  effectiveVoters,
  groupLoyaltyPercent,
  initialState,
  removeGroup,
  reservedPercent,
  setGroupCandidates,
  setAffinityPercent,
  setGroupLoyaltyPercent,
  setGroupName,
  setGroupProminent,
  setReservedPercent,
  setReservedSeats,
  setSeats,
  setTotalCandidates,
  setVoterSharePercent,
  sharesInUse,
  totalReserved,
  totalVoterSharePercent,
  voterSharePercent,
} from "../config/model";
import { hasErrors, invalidFields, issuesFor, validate } from "../config/validate";

/** Mid-tone hues that stay legible on both a light and a dark ground. */
const GROUP_COLORS = [
  "#3b7ea8",
  "#a8743b",
  "#4f8a5b",
  "#8a4f7d",
  "#a85a5a",
  "#6b6fa8",
];

export const groupColor = (i: number) => GROUP_COLORS[i % GROUP_COLORS.length];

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
    else if (k === "html") node.innerHTML = String(v);
    else if (v === true) node.setAttribute(k, "");
    else node.setAttribute(k, String(v));
  }
  for (const c of children) {
    node.append(typeof c === "string" ? document.createTextNode(c) : c);
  }
  return node;
}

function field(labelText: string, control: HTMLElement, note?: HTMLElement) {
  const label = h("label", {}, [h("span", { class: "lbl", text: labelText }), control]);
  if (note) label.append(note);
  return label;
}

function numberInput(attrs: Attrs = {}) {
  return h("input", { type: "number", ...attrs });
}

/* --------------------------------------------------------------- the panel */

export interface ConfigPanel {
  /** Refresh every derived readout, warning and dependent input. */
  sync(): void;
  /** Flag that settings have changed since the last count was run. */
  markStale(stale: boolean): void;
}

export function mountConfigPanel(
  root: HTMLElement,
  state: AppState,
  onRun: () => void
): ConfigPanel {
  root.replaceChildren();

  // Elements whose value or text is derived and refreshed by sync().
  const refs: {
    groupsBox: HTMLElement;
    candidateMeter: HTMLElement;
    candidateNote: HTMLElement;
    seatMeter: HTMLElement;
    seatNote: HTMLElement;
    issueBox: HTMLElement;
    shareNote: HTMLElement;
    runButton: HTMLButtonElement;
    voters: HTMLInputElement;
    seats: HTMLInputElement;
    total: HTMLInputElement;
    votersLabel: HTMLElement;
    perGroup: {
      name: HTMLInputElement;
      candidates: HTMLInputElement;
      reserved: HTMLInputElement;
      percent: HTMLInputElement;
      share: HTMLInputElement;
      shareRow: HTMLElement;
      loyalty: HTMLInputElement;
      prominent: HTMLInputElement;
      notes: HTMLElement;
    }[];
    affinityBox: HTMLElement;
  } = {
    groupsBox: h("div", { class: "groups" }),
    candidateMeter: h("div", { class: "meter" }),
    candidateNote: h("p", { class: "hint" }),
    seatMeter: h("div", { class: "meter" }),
    seatNote: h("p", { class: "hint" }),
    issueBox: h("div", { class: "issues" }),
    shareNote: h("p", { class: "hint" }),
    runButton: h("button", { class: "primary", type: "button" }, ["Run the election"]),
    voters: numberInput({ min: 1, max: 20000 }),
    seats: numberInput({ min: 1, max: 500 }),
    total: numberInput({ min: 1, max: 500 }),
    votersLabel: h("span", { class: "lbl" }),
    perGroup: [],
    affinityBox: h("div", { class: "affinity" }),
  };

  let stale = false;

  /** Re-read everything derived, leaving the field being typed in alone. */
  function sync(): void {
    const active = document.activeElement;
    const setValue = (input: HTMLInputElement, value: string) => {
      if (input !== active) input.value = value;
    };

    const issues = validate(state);
    const reserved = totalReserved(state);
    const standing = allocatedCandidates(state);
    const shares = sharesInUse(state);

    /** Ring the field in red while an error names it. */
    const wrong = invalidFields(issues);
    const flag = (input: HTMLElement, field: string) => {
      const bad = wrong.has(field);
      input.classList.toggle("invalid", bad);
      if (bad) input.setAttribute("aria-invalid", "true");
      else input.removeAttribute("aria-invalid");
    };

    // --- election fields --------------------------------------------------
    setValue(refs.voters, String(effectiveVoters(state)));
    setValue(refs.seats, String(state.seats));
    setValue(refs.total, String(state.totalCandidates));
    refs.voters.disabled = state.selfVoting === true;
    flag(refs.seats, "seats");
    flag(refs.total, "total");
    flag(refs.voters, "voters");
    refs.votersLabel.textContent = state.selfVoting
      ? "Voters (= candidates)"
      : "Voters";

    // --- candidate allocation --------------------------------------------
    refs.candidateMeter.replaceChildren(
      ...state.groups.map((g, i) =>
        h("span", {
          style: `flex-grow:${g.candidates};background:${groupColor(i)}`,
          title: `${g.name}: ${g.candidates}`,
        })
      )
    );
    const split = state.groups.map((g) => `${g.name} ${g.candidates}`).join(" · ");
    refs.candidateNote.textContent =
      standing === state.totalCandidates
        ? `${split} = ${standing}`
        : `${split} = ${standing}, but ${state.totalCandidates} declared.`;
    refs.candidateNote.classList.toggle(
      "mismatch",
      standing !== state.totalCandidates
    );

    // --- reserved seats ---------------------------------------------------
    const free = Math.max(0, state.seats - reserved);
    refs.seatMeter.replaceChildren(
      ...state.groups.map((g, i) =>
        h("span", {
          style: `flex-grow:${g.minSeats};background:${groupColor(i)}`,
          title: `${g.name}: ${g.minSeats} reserved`,
        })
      ),
      h("span", { class: "free", style: `flex-grow:${free}`, title: "Unreserved" })
    );
    refs.seatNote.textContent =
      reserved === 0
        ? `No seats reserved — all ${state.seats} won on votes.`
        : `${reserved} of ${state.seats} seats reserved · ${free} open to all.`;

    // --- groups -----------------------------------------------------------
    state.groups.forEach((g, i) => {
      const r = refs.perGroup[i];
      if (!r) return;
      setValue(r.name, g.name);
      setValue(r.candidates, String(g.candidates));
      setValue(r.reserved, String(g.minSeats));
      setValue(r.percent, String(Math.round(reservedPercent(state, g))));
      setValue(r.share, String(Math.round(voterSharePercent(g))));
      setValue(r.loyalty, String(Math.round(groupLoyaltyPercent(state, i))));
      setValue(r.prominent, String(g.prominent ?? 0));
      r.shareRow.hidden = !shares;
      flag(r.share, "shares");

      flag(r.candidates, `group:${i}:candidates`);
      flag(r.reserved, `group:${i}:reserved`);
      flag(r.name, `group:${i}:name`);

      const mine = [
        ...issuesFor(issues, `group:${i}:reserved`),
        ...issuesFor(issues, `group:${i}:candidates`),
        ...issuesFor(issues, `group:${i}:name`),
      ];
      r.notes.replaceChildren(
        ...mine.map((issue) =>
          h("p", { class: `note ${issue.level}`, text: issue.message })
        )
      );
    });

    // --- how the electorate is split --------------------------------------
    sharesOn.checked = shares;
    sharesOn.disabled = state.selfVoting === true;
    refs.shareNote.textContent = state.selfVoting
      ? "The candidates are the electorate, so each group's share follows its candidate count."
      : shares
        ? `Declared: ${Math.round(totalVoterSharePercent(state))}% of 100%.`
        : "Voters are spread evenly across the groups.";

    // --- validation summary ----------------------------------------------
    const general = issues.filter((i) => !i.field);
    const fieldLevel = issues.filter(
      (i) => i.field && !i.field.startsWith("group:")
    );
    refs.issueBox.replaceChildren(
      ...[...fieldLevel, ...general].map((issue) =>
        h("p", { class: `note ${issue.level}`, text: issue.message })
      )
    );

    const blocked = hasErrors(issues);
    refs.runButton.disabled = blocked;
    refs.runButton.textContent = blocked
      ? "Fix the errors above"
      : stale
        ? "Re-run the election"
        : "Run the election";
    refs.runButton.classList.toggle("stale", stale && !blocked);
  }

  function markStale(next: boolean): void {
    stale = next;
    sync();
  }

  /** Any edit invalidates the displayed result until the count is re-run. */
  function changed(): void {
    stale = true;
    sync();
  }

  /* ---------------------------------------------------------- election box */

  refs.voters.addEventListener("input", () => {
    state.voters = Math.max(1, Math.round(Number(refs.voters.value) || 1));
    changed();
  });
  refs.seats.addEventListener("input", () => {
    setSeats(state, Number(refs.seats.value));
    changed();
  });
  refs.total.addEventListener("input", () => {
    setTotalCandidates(state, Number(refs.total.value));
    changed();
  });

  // Declaring the split is optional. An organisation that does not know its own
  // composition is better served spreading voters evenly than inventing shares.
  const sharesOn = h("input", { type: "checkbox" }) as HTMLInputElement;
  sharesOn.addEventListener("change", () => {
    state.equalVoterShares = !sharesOn.checked;
    changed();
  });

  const selfVoting = h("input", { type: "checkbox" }) as HTMLInputElement;
  selfVoting.checked = state.selfVoting === true;
  selfVoting.addEventListener("change", () => {
    state.selfVoting = selfVoting.checked;
    changed();
  });

  const electionBox = h("fieldset", {}, [
    h("legend", { text: "Election" }),
    h("div", { class: "grid-2" }, [
      field("Seats", refs.seats),
      field("Candidates", refs.total),
    ]),
    h("label", {}, [refs.votersLabel, refs.voters]),
    h("label", { class: "check" }, [
      selfVoting,
      h("span", {
        text: "Candidates are the electorate",
      }),
    ]),
    h("label", { class: "check" }, [
      sharesOn,
      h("span", { text: "Declare each group's share of the electorate" }),
    ]),
    refs.shareNote,
    h("p", {
      class: "hint",
      text: "Each candidate ranks themselves first, then everyone else. First preferences then carry no information, so second preferences decide the count.",
    }),
    refs.candidateMeter,
    refs.candidateNote,
    h("p", {
      class: "hint",
      text: "Every number here is entered by hand — changing one never moves another. The groups have to add up to the declared field size, and the fields that don't are marked in red.",
    }),
  ]);

  /* ------------------------------------------------------------- group box */

  function renderGroups(): void {
    refs.perGroup = [];
    refs.groupsBox.replaceChildren();

    state.groups.forEach((g, i) => {
      const name = h("input", { type: "text" }) as HTMLInputElement;
      const candidates = numberInput({ min: 0, max: 500 }) as HTMLInputElement;
      const reserved = numberInput({ min: 0, max: 500 }) as HTMLInputElement;
      const percent = numberInput({ min: 0, max: 100, step: 1 }) as HTMLInputElement;
      const share = numberInput({ min: 0, max: 100, step: 1 }) as HTMLInputElement;
      const shareRow = field("Share of electorate (%)", share);
      const loyalty = numberInput({ min: 0, max: 100, step: 5 }) as HTMLInputElement;
      const prominent = numberInput({ min: 0, max: 500 }) as HTMLInputElement;
      const notes = h("div", { class: "group-notes" });

      name.addEventListener("input", () => {
        setGroupName(state, i, name.value);
        changed();
      });
      candidates.addEventListener("input", () => {
        if (candidates.value === "") return;
        setGroupCandidates(state, i, Number(candidates.value));
        changed();
      });
      reserved.addEventListener("input", () => {
        if (reserved.value === "") return;
        setReservedSeats(state, i, Number(reserved.value));
        changed();
      });
      percent.addEventListener("input", () => {
        if (percent.value === "") return;
        setReservedPercent(state, i, Number(percent.value));
        changed();
      });
      share.addEventListener("input", () => {
        if (share.value === "") return;
        setVoterSharePercent(state, i, Number(share.value));
        changed();
      });
      loyalty.addEventListener("input", () => {
        if (loyalty.value === "") return;
        setGroupLoyaltyPercent(state, i, Number(loyalty.value));
        changed();
      });
      prominent.addEventListener("input", () => {
        if (prominent.value === "") return;
        setGroupProminent(state, i, Number(prominent.value));
        changed();
      });

      const header = h("div", { class: "group-head" }, [
        h("span", { class: "chip", style: `background:${groupColor(i)}` }),
        name,
      ]);
      if (state.groups.length > 1) {
        const remove = h("button", {
          class: "icon",
          type: "button",
          title: `Remove ${g.name}`,
          "aria-label": `Remove ${g.name}`,
        }, ["×"]);
        remove.addEventListener("click", () => {
          removeGroup(state, i);
          renderGroups();
          renderAffinity();
          changed();
        });
        header.append(remove);
      }

      refs.groupsBox.append(
        h("fieldset", { class: "group" }, [
          header,
          h("div", { class: "grid-3" }, [
            field("Candidates", candidates),
            field("Reserved", reserved),
            field("%", percent),
          ]),
          shareRow,
          h("div", { class: "grid-2" }, [
            field("Partisanship (%)", loyalty),
            field("Known by name", prominent),
          ]),
          notes,
        ])
      );

      refs.perGroup.push({
        name,
        candidates,
        reserved,
        percent,
        share,
        shareRow,
        loyalty,
        prominent,
        notes,
      });
    });
  }

  /**
   * The matrix of how each group's voters feel about each other group.
   *
   * A grid rather than a list because the relation is directed: the cell for
   * "A's voters, B's candidates" is a different fact from the cell below it,
   * and a control that set both at once would quietly destroy the asymmetry
   * that makes the matrix worth having. Rows are the voters; columns are the
   * candidates being judged.
   */
  function renderAffinity(): void {
    refs.affinityBox.replaceChildren();
    const G = state.groups.length;
    if (G < 2) {
      refs.affinityBox.append(
        h("p", {
          class: "hint",
          text: "With one group there is nobody to cross to.",
        })
      );
      return;
    }

    const head = h("tr", {}, [h("th", { class: "corner", text: "" })]);
    state.groups.forEach((g, j) => {
      head.append(
        h("th", { class: "num", title: `${g.name}'s candidates` }, [
          h("span", { class: "chip", style: `background:${groupColor(j)}` }),
        ])
      );
    });

    const rows = state.groups.map((g, i) => {
      const tr = h("tr", {}, [
        h("th", { class: "left" }, [
          h("span", { class: "chip", style: `background:${groupColor(i)}` }),
          h("span", { text: g.name }),
        ]),
      ]);
      state.groups.forEach((_, j) => {
        if (i === j) {
          tr.append(h("td", { class: "self", text: "—" }));
          return;
        }
        const cell = numberInput({
          min: -100,
          max: 100,
          step: 10,
        }) as HTMLInputElement;
        cell.value = String(Math.round(affinityPercent(state, i, j)));
        cell.title = `How ${state.groups[i].name}'s voters rank ${state.groups[j].name}'s candidates`;
        cell.addEventListener("input", () => {
          if (cell.value === "") return;
          setAffinityPercent(state, i, j, Number(cell.value));
          changed();
        });
        tr.append(h("td", {}, [cell]));
      });
      return tr;
    });

    refs.affinityBox.append(
      h("div", { class: "scroll" }, [
        h("table", { class: "matrix" }, [
          h("thead", {}, [head]),
          h("tbody", {}, rows),
        ]),
      ]),
      h("p", {
        class: "hint",
        text: "Read a row as: these voters, judging those candidates. 0 is indifference — the group counts for nothing either way. 100 is treating them as one's own. Negative is hostility, which pushes them down the ballot rather than merely leaving them off it. The two halves are independent on purpose: a large party may be happy to rank a small one whose voters will not return the favour.",
      })
    );
  }

  const addBtn = h("button", { type: "button", class: "wide" }, ["Add a group"]);
  addBtn.addEventListener("click", () => {
    addGroup(state);
    renderGroups();
    renderAffinity();
    changed();
  });

  /* ------------------------------------------------------------ behaviour */

  const slider = (
    labelText: string,
    min: number,
    max: number,
    step: number,
    get: () => number,
    set: (v: number) => void,
    format: (v: number) => string
  ) => {
    const input = h("input", { type: "range", min, max, step }) as HTMLInputElement;
    const value = h("span", { class: "value", text: format(get()) });
    input.value = String(get());
    input.addEventListener("input", () => {
      set(Number(input.value));
      value.textContent = format(Number(input.value));
      changed();
    });
    return h("label", {}, [
      h("span", { class: "row" }, [
        h("span", { class: "lbl", text: labelText }),
        value,
      ]),
      input,
    ]);
  };

  const seedInput = numberInput() as HTMLInputElement;
  seedInput.value = String(state.seed);
  seedInput.addEventListener("input", () => {
    state.seed = Math.round(Number(seedInput.value) || 0);
    changed();
  });

  const depthLabel = slider(
    "Preferences each voter gives",
    1,
    500,
    1,
    () => state.rankingDepth,
    (v) => (state.rankingDepth = v),
    (v) => String(v)
  );

  const behaviourBox = h("fieldset", {}, [
    h("legend", { text: "How people vote" }),
    slider(
      "Default partisanship",
      0,
      1,
      0.05,
      () => state.blocLoyalty,
      (v) => (state.blocLoyalty = v),
      (v) => v.toFixed(2)
    ),
    slider(
      "Spread in candidate appeal",
      0,
      1,
      0.05,
      () => state.qualitySpread,
      (v) => (state.qualitySpread = v),
      (v) => v.toFixed(2)
    ),
    depthLabel,
    field("Ballot seed", seedInput),
    h("p", {
      class: "hint",
      text: "Default partisanship applies only to groups that set none of their own. Low appeal spread makes candidates interchangeable, which is what produces ties worth watching.",
    }),
  ]);

  /* ----------------------------------------------------------- tie-breaks */

  const tieMethod = h("select", {}, [
    h("option", { value: "f", text: "Forwards, then Ordered" }),
    h("option", { value: "b", text: "Backwards, then Ordered" }),
    h("option", { value: "o", text: "Ordered only" }),
  ]) as HTMLSelectElement;
  tieMethod.value = state.tieMethod;
  tieMethod.addEventListener("change", () => {
    const v = tieMethod.value;
    state.tieMethod = v === "b" || v === "o" ? v : "f";
    changed();
  });

  const tieSeed = numberInput() as HTMLInputElement;
  tieSeed.value = String(state.tieSeed);
  tieSeed.addEventListener("input", () => {
    state.tieSeed = Math.round(Number(tieSeed.value) || 0);
    changed();
  });

  const tieBox = h("fieldset", {}, [
    h("legend", { text: "Tie-breaking, fixed in advance" }),
    field("Primary method", tieMethod),
    field("Draw seed", tieSeed),
    h("p", {
      class: "hint",
      text: "Declare the method and the seed before voting opens and the whole count becomes reproducible.",
    }),
  ]);

  /* --------------------------------------------------------------- footer */

  refs.runButton.addEventListener("click", () => {
    stale = false;
    onRun();
    sync();
  });

  const reroll = h("button", { type: "button" }, ["New ballots"]);
  reroll.addEventListener("click", () => {
    state.seed = Math.floor(Math.random() * 1e9);
    seedInput.value = String(state.seed);
    stale = false;
    onRun();
    sync();
  });

  const reset = h("button", { type: "button" }, ["Reset"]);
  reset.addEventListener("click", () => {
    Object.assign(state, initialState());
    renderGroups();
    renderAffinity();
    seedInput.value = String(state.seed);
    tieSeed.value = String(state.tieSeed);
    tieMethod.value = state.tieMethod;
    selfVoting.checked = state.selfVoting === true;
    sharesOn.checked = sharesInUse(state);
    stale = false;
    onRun();
    sync();
  });

  root.append(
    electionBox,
    h("div", { class: "seats-summary" }, [
      refs.seatMeter,
      refs.seatNote,
      h("p", {
        class: "hint",
        text: "Reserved seats are a floor, not a cap: a group that earns more keeps them. Within one group the seat count and the percentage stay in step; nothing else moves.",
      }),
    ]),
    refs.groupsBox,
    addBtn,
    h("fieldset", {}, [
      h("legend", { text: "How the groups regard each other" }),
      refs.affinityBox,
    ]),
    behaviourBox,
    tieBox,
    refs.issueBox,
    refs.runButton,
    h("div", { class: "btn-row" }, [reroll, reset])
  );

  renderGroups();
  renderAffinity();
  sync();

  return { sync, markStale };
}
