# STV Simulator — reserved seats and pre-declared tie-breaking

A browser app that simulates a Single Transferable Vote election with
**reserved seats for several groups** and a **tie-breaking rule fixed before
the ballots are counted**.

Set the size of the electorate, define the groups, give each a reserved-seat
floor, and the app generates ballots, runs the count, and shows every count,
transfer, tie and constraint that shaped the result.

## Running it

Everything runs from the `app/` directory. Node 18+ is required; there is no
database, backend or network access involved.

```bash
cd app
npm install
```

| Command | What it does |
|---|---|
| `npm run dev` | Starts the app at **http://localhost:5173**. Edit the settings on the left, press *Run the election*. |
| `npm test` | Runs the regression tests against the reference paper's published results, plus the import, withdrawal and configuration tests. |
| `npm run build` | Type-checks and produces a static bundle in `dist/`. |
| `npm run test:watch` | Re-runs the tests as you edit. |

### Trying it out

The app opens on a worked example — 100 voters, 72 candidates, three groups,
12 seats — and counts it immediately, so there is a result on screen before you
change anything. From there:

- **Watch a floor actually bite.** Raise *Minority bloc* reserved seats to 4.
  The *Reserved-seat interventions* card fills up with the counts where the
  floor changed who was eliminated.
- **Declare the electorate's split, or don't.** *Share of electorate* is
  optional: switch it off and voters are spread evenly across the groups. Left
  on, each group's share is entered as a whole percentage and the three have to
  add up to 100. The shares only bite in combination with *Bloc loyalty* — at
  loyalty 0 they change nothing, and a self-voting electorate ignores them
  entirely.
- **Make ties decide the election.** Drag *Spread in candidate appeal* to 0.
  Candidates become interchangeable, so far more ties reach the Ordered method
  and the seeded draw.
- **Check reproducibility.** Note the winners, change the draw seed, run again —
  some seats move. Change it back and the original result returns exactly. That
  is the property that makes publishing the seed in advance meaningful.
- **Confirm the count.** *Count by count* shows every quota, transfer, election
  and elimination, so any result on screen can be traced by hand.

## Checking whether the rules are possible

The **Feasibility** tab answers one question before anyone votes: *can these
reserved-seat floors actually be met by the people standing?* It needs no
ballots. Describe who is standing and what the rules propose:

```
C01: woman, ethnicity-A          seats: 36
C02: woman, ethnicity-C          woman: 30%
C03: man, orientation-Y          ethnicity-C: 2
```

Two things are checked, and only the first is arithmetic. The floors have to fit
in the chamber — and the report says how many seats are left genuinely open, or
warns when the answer is none.

The second check is the reason the tab exists. Because the count needs disjoint
groups, each candidate fills at most one reserved seat, which makes feasibility
a matching problem. Two categories can each look satisfiable and be jointly
impossible because they draw on the same few people:

```
Per-category:  ethnicity-C — floor 2, 2 eligible  → fine
               orientation-Y — floor 2, 3 eligible → fine
               4 of 36 seats → fits

Assignment:    {ethnicity-C, orientation-Y} need 4 seats between them,
               but only 3 candidates qualify for any of them
```

Every check you can do by eye passes; no valid assignment exists. The report
names the offending pair and says how far a floor has to come down, because
"lower a floor" is not advice until you know which one.

When it *is* feasible the report hands back the **declaration list** — the one
category each candidate should declare, published with the candidate list before
ballots open. That is not a by-product; it is the artefact the disjointness rule
requires, and nothing else produces it.

Each category also shows its **headroom**: the largest floor it could carry with
the others left alone. Where headroom equals the floor, that constraint binds —
it is the one that fails first if somebody withdraws.

A floor written as a percentage is converted to the whole number the count will
use, and the report says which. This is not cosmetic: the obvious expression
`Math.ceil((pct / 100) * seats)` reserves an extra seat in forty cases below 300
seats — `7%` of `100` gives 8 — because the product lands a hair above the
integer. See [`src/seats.ts`](src/seats.ts).

## Counting ballots cast elsewhere

The **Ballots cast** tab counts real ballots instead of generated ones. Paste
or load a file and the app works out its shape:

| Shape | What it looks like |
|---|---|
| **BLT** | The OpaVote / OpenSTV interchange format. Carries the seat count, the candidate names and the ballot weights, so nothing else has to be entered. |
| **CSV rank grid** | One column per candidate, each cell that candidate's rank on the ballot. |
| **CSV choice list** | One column per rank position, each cell the *name* of the candidate placed there — what survey and form tools export. |

If someone withdrew after nomination, name them in **Withdrawn candidates**.
Their preferences are struck from every ballot and the ones behind them close
up, so `1:A 2:W 3:B` counts as `1:A 2:B` and the election runs as though they
had never stood — which is not the same as leaving them in with no votes, since
that changes who is eliminated and in what order. A BLT file's own `-N`
withdrawal lines are read automatically, and the published ballot file carries
them back out, so a re-count of the published file agrees with the certified
one.

Reserved seats are declared in the same panel, one group per line:

```
Women (10): A01, A02, A03
Minority bloc (2): B01, B02
```

The bracketed number is the group's floor. A candidate can appear in only one
group; the count requires the groups to be disjoint, and a candidate who filled
two floors at once would satisfy two guarantees with one seat.

Counting these ballots produces the usual result cards, and above them **If the
rule had been different**: the same ballots re-counted under all twelve
combinations of quota (Droop or Hare), quota behaviour (declining as ballots
exhaust, or held at its count-1 value) and tie-breaking family. Each row shows
who that rule elects that the baseline does not, and who it drops. When every
rule elects the same people, the procedural argument is moot and the card says
so; when they do not, the card names the seats that turn on the rule.

Every assumption the reader makes is reported rather than applied silently —
dropped empty ballots, expanded ballot weights, ignored columns, repeated names.

## Counting from the command line

The browser can count an election, but only for whoever is holding the mouse.
Publishing a ballot file and its digest is a claim that the result follows from
them; this is how someone who does not trust the claim checks it, on their own
machine, without being asked to reproduce a sequence of clicks.

```
npm run count -- ballots.blt --rules rules.json
```

Out comes the elected list in the order they were elected, every floor and
whether it was met, every tie and how it was settled, and the count-by-count
summary — with the SHA-256 of both input files in the header, so the report
says what it counted and not merely what it was pointed at. Two people counting
the same ballots under the same rules get files that differ in no byte.

| | |
|---|---|
| `--rules <file>` | The rules, below. Without it the count uses the defaults and the ballot file's own seat count. |
| `--seats <n>` | Seats to fill, when neither file says. |
| `--counts` | Every candidate's total at every count, rather than the summary. |
| `--json` | The whole count as data, for checking it mechanically. |
| `--out <file>` | Write to a file instead of stdout. |

It exits 0 if the count ran and 1 if it could not, and when it could not it says
why and counts nothing.

### The rules file

The point of writing the rules down separately is that *which quota, which
tie-break, which floors, which seed* stops being something the operator
remembers setting and becomes an artifact — committed before the vote,
published beside the ballots, handed to anyone who wants to reproduce the
result. A count is only reproducible if its rules are as public as its ballots.

```json
{
  "title": "Council election 2026",
  "seats": 36,
  "quota": "droop",
  "quotaDeclines": true,
  "tieBreak": "ordered",
  "seed": 1234,
  "countPartialBallots": true,
  "withdrawn": ["C41"],
  "reserved": [
    { "name": "Women", "seats": 11, "candidates": ["C08", "C09"] },
    { "name": "Ethnicity C", "seats": 2, "candidates": ["C06", "C07"] }
  ]
}
```

Reading it is deliberately strict. Every default is a decision someone might
contest, so a misspelt key is an error rather than a silent fall-back to the
default — `"tiebreak"` for `"tieBreak"` stops the count instead of quietly
counting under a rule nobody chose. A candidate name that matches nothing on the
ballots is an error too, since a floor that stopped applying because of a typo
would change the result without telling anyone. If the rules and the ballot file
disagree about the seat count, it refuses both: one of the two documents is
wrong, and choosing which would decide the election.

Omitting `seed` is allowed but warned about — if a tie reaches the random draw
the result is not reproducible, and the seed has to be fixed before voting
opens rather than after the tie appears.

A worked pair is in [`test/fixtures/`](test/fixtures/): 72 candidates, 400
ballots, six reserved categories.

## Configuring an election

Every number is entered by hand, and nothing you type moves anything else:

- **Fields do not correct each other.** Change one group's candidate count and
  only that group changes. If the groups no longer add up to the declared field
  size, the total is marked in red and the run is blocked — a set of numbers
  that does not fit is exactly what has to be seen, not silently repaired.
- **An over-committed floor stands.** Reserving more seats than the chamber has
  is not capped; the seat total is marked wrong and the count is blocked. The
  same is true of a floor larger than the group's own candidate list.
- **Seats and percentages stay in step within a group.** Set a floor either way;
  the two fields track each other, and nothing outside that group moves.
- **Shares of the electorate are optional.** Switch them off and voters spread
  evenly. Left on, each is a whole percentage and the group shares have to add
  up to 100.
- **Errors block the count, warnings do not.** Anything uncountable — more seats
  than candidates, floors exceeding the seats — disables the run button and says
  what to fix. A group with no candidates, or ballots too shallow for the seats,
  is shown but still counts.

## Verified against the reference implementation

The engine is differential-tested against the actual R `vote` package, not just
against the paper. 600 random elections — 3–8 candidates, 4–23 ballots, both
tie-breaking methods, a third of them with a reserved group — are counted by
both implementations and compared on **elected order, elimination order, the
quota at every count, and every candidate's vote total at every count**.

```bash
npm run difftest:gen -- 600     # generate cases
npm run difftest:ref            # count them with the R package (needs R + vote)
npm run difftest                # compare
```

Result: **every comparable case agrees**, except five where the reference is
wrong (see below). Cases the reference settled with a random draw are skipped,
because R's Mersenne-Twister and our seeded generator cannot agree by
construction.

### Two places this engine deliberately differs from the R package

**1. Ties separated only by floating-point rounding.** The reference compares
vote totals exactly. Totals are sums of transfer weights, so candidates who are
mathematically tied routinely differ in the last bits — and the reference then
picks whichever float happened to land lower, without recording a tie or
consulting its own tie-break rule. In one differential case R eliminated a
candidate on a gap of 8.9e-16. This engine compares with a tolerance, so those
ties reach the declared tie-break rule instead. All five remaining differential
disagreements are this, and in each one the reference is the one bypassing its
own documented behaviour.

**2. The reference's below-quota shortcut for reserved seats.** The R
implementation contains a rule the paper never describes: once no unmarked
candidate remains in play, it elects the leading marked candidate *regardless of
the quota*. With one group and one seat this turns a three-count election into a
single count, electing on 4.000 votes against a quota of 5.001.

This engine does not do that by default, for two reasons. The published
Algorithm 1 never elects below quota; and here every candidate normally belongs
to a group, so the rule would fire from the first count and collapse the count
into a plurality. Worse, generalized to several groups it elects the leading
marked candidate without checking *which* group's minimum is outstanding, and
can leave a group below its floor — the engine's own end-of-count assertion
catches this.

`referenceGroupShortcut: true` enables the reference behaviour. Turning it on
accounts for 32 of the 37 differential disagreements, which is how the rule was
identified in the first place.

## Where the algorithm comes from

The count implements Algorithm 1 of

> Raftery, A. E., Ševčíková, H. and Silverman, B. W. (2021).
> *The vote Package: Single Transferable Vote and Other Electoral Systems in R.*
> The R Journal 13/2, 673–697.

`test/stv.test.ts` reproduces that paper's published worked examples
number-for-number — the `food_election` and `faculty` counts, their quota
sequences and transfers, the `ordered.tiebreak` ranking, the `fo` and `f`
tie-break labels, and the reserved-seats example. If the engine ever drifts from
the reference, those tests fail.

## Tie-breaking, declared in advance

Ties are broken by a three-step cascade, and the label recorded for each tie
says how far down it had to go:

| Label | What settled it |
|---|---|
| `f` / `b` | **Forwards** or **Backwards**: the earliest (or latest) count at which the tied candidates had different votes. |
| `fo` / `bo` | Forwards/Backwards failed; the **Ordered** method settled it. |
| `fos` / `bos` | Ordered failed too; a **seeded random draw** settled it. |

The **Ordered** method ranks candidates by their number of first preferences,
breaking ties on second preferences, then third, and so on. It is computed from
the ballots **once, before the count begins**, and never revised as candidates
are elected or eliminated.

This is what makes the rule publishable in advance. The two things a returning
officer must commit to — the primary method (`f` or `b`) and the draw seed — are
both chosen before voting opens. Everything else is a deterministic function of
the ballots. Publish those two values up front and anyone can re-run the count
and get the identical result, so no tie can be steered after the ballots are
seen.

At the default settings (100 voters, 72 candidates, 10 preferences each) around
**25 candidates attract no preferences at all**. They are all tied with each
other, the Ordered method cannot separate them, and their elimination order is
decided purely by the seeded draw. That is not a defect — it is the reason the
seed has to be committed beforehand.

## Reserved seats across several groups

The reference implementation supports exactly **one** marked group. The paper
notes the extension to several constraints is possible but leaves it
unimplemented:

> However, in the vote package, for now, it is implemented only for one
> constraint.

This app implements that extension for any number of **disjoint** groups, each
with a minimum. Writing `deficit(g)` for the seats group `g` still needs to
reach its floor, and `free` for the seats left over once every floor is provided
for:

- **A candidate may be elected** if their own group still has a deficit, or if
  `free > 0`. So once the seats not spoken for are used up, only candidates from
  groups still short of their floor can win.
- **A candidate may be eliminated** only if their group would still have enough
  candidates in play to reach its floor.
- **When `free` reaches 0**, candidates in groups with no deficit can no longer
  win anything, so elimination is restricted to them — even when they are ahead
  on votes.

Reduced to one group this is exactly the paper's rule, and the test suite
verifies it reproduces the paper's example: Gauss is eliminated despite
outpolling both Cauchy and Poisson, because the only seat left was the reserved
one.

Floors are **minimums, not quotas** — a group that earns more seats than its
floor keeps them.

The app records every point where a floor changed the outcome, under
*Reserved-seat interventions*, so a constrained result can always be told apart
from one the votes produced on their own.

## Describing a political electorate

A demographic model needs one number: how much people favour their own. A
political one does not, because parties are not symmetric and independents are
not a party. Four things are set separately.

**Partisanship, per group.** Each group carries its own, so a disciplined party
and a loose caucus can sit in the same room. The electorate-wide *default
partisanship* applies only to groups that set none of their own.

**How the groups regard each other**, as a grid. Rows are the voters doing the
judging, columns the candidates being judged.

|  | Party A | Party B | Independents |
|---|---|---|---|
| **Party A** | — | 40 | 0 |
| **Party B** | −80 | — | 0 |
| **Independents** | 0 | 0 | — |

The grid is **directed, and the two halves are independent**. Here A's voters
will happily rank B while B's voters push A to the bottom — which is the usual
shape of a real falling-out, and is exactly what a single number per pair cannot
say. `0` is indifference: the group counts for nothing either way, which is what
the model assumed before the grid existed. Negative is hostility, and it is not
the same as indifference — an indifferent voter may still rank you on your
merits, a hostile one demotes you for what you are.

**Slate discipline.** Loyalty says a bloc prefers its own people; it does not
say the bloc agrees on *which of them comes first*. A party that circulates a
ranked list gets both, and the difference is larger than it looks: when everyone
writes the same name at the top, that name clears the quota on the first count
and those ballots are spent immediately; when each member orders the same people
to their own taste, the group's vote spreads thin and is settled by transfers
instead. Set per group, from 0 (private taste) to 1 (everyone follows the list).

**Candidates known by name.** A group can declare that some of its candidates
are recognised outside it. They carry a pull that owes nothing to anyone's
group, which is what makes an unorganised field expressible: no bloc discipline
at all, but a handful of names everybody knows.

**Shares of the electorate**, as before.

### Elections a body holds for itself

In an internal election most of the electorate is often standing. Set
**candidates vote** and every candidate casts a ballot ranking themselves first,
alongside `voters − candidates` ordinary members who do not stand. This is not a
detail. A candidate's own first preference is a fixed block of the quota that
costs nothing to obtain, and the smaller the quota the larger that block looms —
which is exactly the regime a body elects itself in.

It also puts a ceiling on the count that no amount of good behaviour can lift.
Every candidate who is *not* elected holds their own ballot at full weight until
they are eliminated, so that weight is committed in advance to being spent
somewhere other than the voter's first preference. In a 114-voter, 72-candidate,
36-seat election, 36 units — **31.6% of the electorate** — are spoken for before
a single vote is read.

`selfVoting` is the limiting case where nobody but the candidates votes.

### Then look at the ballots before counting them

All of the above are weights on a score, not predictions. Setting a group's
partisanship to 60 does not mean 60% of its voters will rank their own first —
it depends on how many candidates the group has, how deep the ballots go, and
what else is on offer.

So the result page opens with **what the ballots look like**, measured from the
ballots themselves and not repeated back from the settings: first preferences
per group against that group's share of the electorate, the share of ballots
that never leave their own group, the candidates nobody ranked at all, and a
grid of where each group's first preferences actually went.

That last grid is the one to check. Its diagonal is the loyalty the ballots
*show*, which is the figure to compare against what you know about the
organisation — and its off-diagonal is whether the affinities you set produced
any crossing at all. A first run of the default scenario reports 100% of ballots
never leaving their own group: at that partisanship and ranking depth, the
groups are large enough that no voter ever reaches outside. Nothing in the
settings says so, and nothing but the ballots would have told you.

The intended loop is **configure → look → correct → count**, and the count is
the last step rather than the first.

## What the simulation assumes

- **Groups are disjoint.** Each candidate belongs to exactly one group. Modelling
  overlapping attributes (a candidate who is both a woman and in an ethnic bloc,
  each with its own floor) needs a feasibility check over set intersections
  rather than per-group counters, and is not implemented.
- **No equal rankings.** Voters give a strict order over the candidates they
  rank. The reference package's `equal.ranking` mode is not implemented.
- **Ballots are validated before counting.** A ballot's non-zero entries must be
  exactly 1..r with no duplicates or gaps; anything else is rejected and
  reported on `invalidBallots` rather than counted. Pass `invalidPartial` to
  accept a ballot up to its last good preference instead.
- **Vote totals compare with a tolerance**, not with `===`. Totals are sums of
  floating-point transfer weights, so mathematically tied candidates routinely
  differ in the last bits; comparing exactly would let that noise decide who is
  elected, bypassing the tie-break rule declared before the count.
- **Ballots are synthetic.** Each voter scores every candidate as a mix of a
  group term (their own group's *partisanship*, scaled by how they regard the
  candidate's group), a shared appeal term (*spread in candidate appeal*, so
  popularity is correlated across voters, plus a lift for candidates known by
  name), and private taste, then ranks their top *n*. Lower appeal spread makes
  candidates more interchangeable and produces more ties.
- **Which preferences the count spent** is reported on every result as
  `rankEffect`: the ballot weight that elected someone at each preference rank,
  plus the weight that elected nobody. A ballot ranks many candidates but only
  the part that stays with a candidate at the moment they reach quota does any
  work, so this is the honest answer to "how deep into the ballot did the
  decision go" — and it is usually far shallower than the ballot asked for.
- **Droop quota, recomputed each count.** The quota is
  `live vote / (seats remaining + 1) + 0.001`. It holds steady while surpluses
  transfer exactly and falls as ballots exhaust, which is what lets the final
  seats be filled on a real quota instead of by default. `constantQuota` and
  `quotaHare` are supported by the engine but not exposed in the UI.

## Layout

```
src/stv/          the count — engine only, no DOM
  types.ts          ballots, groups, counts, tie and constraint records
  numeric.ts        tolerant comparison of vote totals
  ballots.ts        ballot validation and partial-validity repair
  rng.ts            seeded RNG (mulberry32)
  orderedTiebreak.ts  the Ordered method, computed before the count
  tiebreak.ts       the forwards/backwards → Ordered → draw cascade
  stv.ts            Algorithm 1 + generalized reserved seats
src/sim/          synthetic electorate generation
  generate.ts       per-group partisanship, the directed affinity grid, prominence
src/analysis/
  picture.ts        what the ballots look like, measured before the count
  breadth.ts        plurality-at-large reconstructed from ranked ballots
  sweep.ts          the same ballots under all twelve rule variants
tools/political-group.ts  a real internal election, rebuilt in the simulator
src/config/       config state and validation
  model.ts          plain setters; nothing you type moves anything else
  validate.ts       blocking errors and non-blocking warnings
src/import/       reading ballots and reserved-seat plans cast elsewhere
src/feasibility/  whether a set of floors can be met at all
src/cli/          the rules file and the written report — no I/O
  rules.ts          strict reader for rules.json
  report.ts         the count as diffable text, or as JSON
tools/stv.ts      the command-line shell: arguments in, files read, text out
src/ui/           rendering
  config.ts         the settings panel, built once and mutated in place
  results.ts        outcome, tie log, count table
test/             regression tests against the paper, plus audit regressions
```

The engine has no dependency on the UI or on the simulator, so it can be reused
directly against real ballots: pass an `N × M` matrix of preference ranks
(0 = unranked) to `stv()`.
