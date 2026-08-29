# STV voting

Single Transferable Vote with reserved seats for multiple groups and a
tie-breaking rule fixed before the ballots are counted.

## Layout

| Path | What it is |
|---|---|
| [`app/`](app/) | The simulator — TypeScript STV engine, a political electorate generator, ballot-file readers, a reserved-seat feasibility checker, a command-line counter, and browser UI. Start here. |
| [`docs/`](docs/) | The reference paper and the project roadmap. |
| [`vote/`](vote/) | The installed R `vote` package, kept as the reference implementation. |

## Quick start

```bash
cd app
npm install
npm run dev       # http://localhost:5173
npm test          # regression tests against the reference paper, plus import, withdrawal and config tests
```

To count an election without a browser — which is how a published result gets
checked by someone who does not trust the person who published it:

```bash
npm run count -- ballots.blt --rules rules.json
```

The report carries the SHA-256 of both input files, and two people counting the
same ballots under the same rules get output that differs in no byte.

See [`app/README.md`](app/README.md) for what to try first, the algorithm's
provenance, and the assumptions the simulation makes.

## Documents

- **[`docs/exp.md`](docs/exp.md)** — (in Persian) five experiments on the
  simulator: forwards-then-ordered versus ordered-only tie-breaking, whether the
  random draws touch the result, and how bloc loyalty interacts with
  reserved-seat floors. Every number is produced by
  [`app/tools/experiments.ts`](app/tools/experiments.ts), which is deterministic.
- **[`docs/doc.md`](docs/doc.md)** — (in Persian) a report on four defects found
  in the R `vote` package during differential testing, each with a
  self-contained reproduction. Written to be circulated as a caution to others
  using the package.
- **[`docs/changes.md`](docs/changes.md)** — (in Persian) a short note on the
  feasibility checker, the command-line counter and its rules file, and the
  percentage-rounding defect found while building them.
- **[`docs/roadmap.html`](docs/roadmap.html)** — *Simulator to Ballot Box*: the
  six-phase plan for turning the simulator into a system that can run binding
  internal elections. Open it in a browser.
- **`docs/The vote Package_ …pdf`** — Raftery, A. E., Ševčíková, H. and
  Silverman, B. W. (2021), *The vote Package: Single Transferable Vote and Other
  Electoral Systems in R*, The R Journal 13/2, 673–697. The count implements
  this paper's Algorithm 1, and the test suite reproduces its worked examples.

The roadmap is also published as a private web page. Republishing it from a new
file path would create a *separate* page rather than updating that one, so pass
the existing URL when updating it.
