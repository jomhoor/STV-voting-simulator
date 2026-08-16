import "./style.css";
import { initialState } from "./config/model";
import { generateElectorate } from "./sim/generate";
import { stv } from "./stv/stv";
import { mountConfigPanel } from "./ui/config";
import { renderError, renderResults } from "./ui/results";

const state = initialState();

const configEl = document.getElementById("config") as HTMLElement;
const resultsEl = document.getElementById("results") as HTMLElement;

function run(): void {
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
  } catch (err) {
    renderError(resultsEl, err instanceof Error ? err.message : String(err));
  }
}

mountConfigPanel(configEl, state, run);
run();
