import "./style.css";
import { ballotPicture } from "./analysis/picture";
import { sweep } from "./analysis/sweep";
import { initialState } from "./config/model";
import { generateElectorate } from "./sim/generate";
import type { Electorate, SimConfig } from "./sim/generate";
import { stv } from "./stv/stv";
import { groupColor, mountConfigPanel } from "./ui/config";
import {
  feasibilityCard,
  initialFeasibilityState,
  mountFeasibilityPanel,
} from "./ui/feasibility";
import { mountImportPanel, initialImportState } from "./ui/import";
import type { ImportRun } from "./ui/import";
import { mountReleaseCard } from "./ui/release";
import { pictureCard } from "./ui/picture";
import { renderError, renderResults } from "./ui/results";
import { sweepCard } from "./ui/sweep";

type Mode = "simulate" | "import" | "feasibility";

const state = initialState();
const importState = initialImportState();
const feasibilityState = initialFeasibilityState();

const configEl = document.getElementById("config") as HTMLElement;
const resultsEl = document.getElementById("results") as HTMLElement;

const tabs = document.createElement("div");
tabs.className = "modes";
const panelEl = document.createElement("div");
configEl.append(tabs, panelEl);

/* ------------------------------------------------------- simulated ballots */

function runSimulation(): void {
  try {
    const electorate = generateElectorate(state);
    const result = stv(electorate.ballots, electorate.candidates, {
      nseats: state.seats,
      groups: electorate.groups,
      ties: state.tieMethod,
      seed: state.tieSeed,
    });
    renderResults(
      resultsEl,
      result,
      electorate,
      state,
      state.tieSeed,
      state.tieMethod
    );
    // The ballots come before the count, and so does the chance to notice that
    // they do not describe the organisation being modelled.
    resultsEl.insertAdjacentHTML(
      "afterbegin",
      pictureCard(ballotPicture(electorate), groupColor)
    );
    mountReleaseCard(resultsEl, {
      ballots: electorate.ballots,
      candidates: electorate.candidates,
      seats: state.seats,
      title: "Simulated election",
      provenance: provenance(
        state.seats,
        state.tieMethod,
        state.tieSeed,
        electorate.groups.map((g) => `${g.name}: ${g.minSeats}`)
      ),
    });
  } catch (err) {
    renderError(resultsEl, err instanceof Error ? err.message : String(err));
  }
}

/** The rules the count ran under, written into the published file's header. */
function provenance(
  seats: number,
  ties: string,
  seed: number,
  floors: string[]
): string[] {
  return [
    "Ballots as counted, in canonical form: identical ballots merged and given",
    "a weight, then sorted. Arrival order is absent by construction.",
    `Seats: ${seats}`,
    `Tie-breaking: ${ties}, draw seed ${seed}`,
    ...(floors.length ? [`Reserved-seat floors: ${floors.join(" | ")}`] : []),
  ];
}

/* -------------------------------------------------------- imported ballots */

function runImport(run: ImportRun | null): void {
  if (!run) {
    resultsEl.replaceChildren();
    return;
  }
  const { parsed, groups, withdrawn } = run;
  const options = {
    nseats: importState.seats,
    groups,
    withdrawn,
    seed: importState.tieSeed,
    invalidPartial: importState.invalidPartial,
  };

  try {
    const result = stv(parsed.ballots, parsed.candidates, {
      ...options,
      ties: importState.tieMethod,
    });

    // The result cards are written against a generated electorate; imported
    // ballots supply the same few facts, with every candidate outside a
    // declared group left ungrouped.
    const candidateGroup = parsed.candidates.map((_, c) =>
      groups.findIndex((g) => g.members.includes(c))
    );
    const electorate: Electorate = {
      ballots: parsed.ballots,
      candidates: parsed.candidates,
      groups,
      candidateGroup,
      voterGroup: [],
    };
    const config = {
      ...state,
      seats: importState.seats,
    } as SimConfig;

    renderResults(
      resultsEl,
      result,
      electorate,
      config,
      importState.tieSeed,
      importState.tieMethod
    );

    mountReleaseCard(resultsEl, {
      ballots: parsed.ballots,
      candidates: parsed.candidates,
      seats: importState.seats,
      title: parsed.title ?? "Election",
      withdrawn,
      provenance: provenance(
        importState.seats,
        importState.tieMethod,
        importState.tieSeed,
        groups.map((g) => `${g.name}: ${g.minSeats}`)
      ),
    });

    const report = sweep(parsed.ballots, parsed.candidates, {
      ...options,
      baselineId: `droop-declining-${importState.tieMethod}`,
    });
    resultsEl.insertAdjacentHTML("afterbegin", sweepCard(report));
  } catch (err) {
    renderError(resultsEl, err instanceof Error ? err.message : String(err));
  }
}

/* -------------------------------------------------------------- feasibility */

function runFeasibility(
  report: Parameters<typeof feasibilityCard>[0],
  issues: string[]
): void {
  resultsEl.innerHTML = feasibilityCard(report, issues);
}

/* ------------------------------------------------------------------- modes */

let mode: Mode = "simulate";

function mount(): void {
  tabs.replaceChildren(
    ...(
      [
        ["simulate", "Simulated ballots"],
        ["import", "Ballots cast"],
        ["feasibility", "Feasibility"],
      ] as [Mode, string][]
    ).map(([id, label]) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = label;
      btn.className = mode === id ? "mode active" : "mode";
      btn.addEventListener("click", () => {
        if (mode === id) return;
        mode = id;
        mount();
      });
      return btn;
    })
  );

  if (mode === "simulate") {
    mountConfigPanel(panelEl, state, runSimulation);
    runSimulation();
  } else if (mode === "import") {
    resultsEl.replaceChildren();
    mountImportPanel(panelEl, importState, runImport);
  } else {
    resultsEl.replaceChildren();
    mountFeasibilityPanel(panelEl, feasibilityState, runFeasibility);
  }
}

mount();
