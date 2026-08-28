/**
 * Count an election from the command line.
 *
 *   npm run count -- ballots.blt --rules rules.json
 *
 * The browser can already do this, but only for whoever is holding the mouse.
 * Publishing a ballot file and a digest is a claim that the result follows from
 * them; this is how someone who does not trust the claim checks it, on their
 * own machine, without being asked to reproduce a sequence of clicks.
 *
 * Everything with a judgement in it lives in src/cli, where it is typechecked
 * and tested. This file is the shell: arguments in, files read, text out.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { checkImport, resolveWithdrawn } from "../src/import/check";
import { parseBallots } from "../src/import/parse";
import { sha256Hex } from "../src/export/release";
import { readRules } from "../src/cli/rules";
import { jsonReport, textReport } from "../src/cli/report";
import { stv } from "../src/stv/stv";

const USAGE = `Count an STV election.

  npm run count -- <ballots> [options]

  <ballots>          A .blt file, or a CSV of rankings.

  --rules <file>     JSON: seats, quota, tie-break, seed, reserved seats.
  --seats <n>        Seats to fill, if neither the ballots nor the rules say.
  --counts           Print every candidate's total at every count.
  --json             Print the whole count as JSON instead of text.
  --out <file>       Write the report to a file instead of stdout.
  --help

Exit code 0 if the count ran, 1 if it could not.`;

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

interface Args {
  ballots?: string;
  rules?: string;
  seats?: number;
  counts: boolean;
  json: boolean;
  out?: string;
  help: boolean;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { counts: false, json: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const need = (what: string): string => {
      const v = argv[++i];
      if (v === undefined) fail(`${a} needs ${what}.`);
      return v;
    };
    if (a === "--help" || a === "-h") args.help = true;
    else if (a === "--rules") args.rules = need("a file");
    else if (a === "--seats") args.seats = Number(need("a number"));
    else if (a === "--out") args.out = need("a file");
    else if (a === "--counts") args.counts = true;
    else if (a === "--json") args.json = true;
    else if (a.startsWith("-")) fail(`Unknown option ${a}.\n\n${USAGE}`);
    else if (args.ballots === undefined) args.ballots = a;
    else fail(`Only one ballot file at a time; got "${args.ballots}" and "${a}".`);
  }
  return args;
}

function read(path: string, what: string): string {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return fail(`Could not read the ${what} at ${path}.`);
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.ballots) {
    process.stdout.write(`${USAGE}\n`);
    process.exit(args.help ? 0 : 1);
  }

  const ballotText = read(args.ballots, "ballot file");
  const ballotDigest = await sha256Hex(ballotText);

  let parsed;
  try {
    parsed = parseBallots(ballotText);
  } catch (e) {
    return fail(`${args.ballots}: ${(e as Error).message}`);
  }

  let rulesDoc: unknown = {};
  let rulesDigest: string | undefined;
  if (args.rules) {
    const text = read(args.rules, "rules file");
    rulesDigest = await sha256Hex(text);
    try {
      rulesDoc = JSON.parse(text);
    } catch (e) {
      return fail(`${args.rules} is not valid JSON: ${(e as Error).message}`);
    }
  }
  if (args.seats !== undefined) {
    (rulesDoc as Record<string, unknown>).seats ??= args.seats;
  }

  const rules = readRules(rulesDoc, parsed.candidates, parsed.seats);

  // A withdrawal in the ballot file and one in the rules are the same event
  // written in two places; take the union so neither is silently dropped.
  const fromFile = parsed.withdrawn ?? [];
  const withdrawn = [...new Set([...(rules.options.withdrawn ?? []), ...fromFile])].sort(
    (a, b) => a - b
  );
  if (withdrawn.length) rules.options.withdrawn = withdrawn;

  const issues = checkImport({
    parsed,
    seats: rules.options.nseats,
    // The plan's own errors are already in `rules.errors`; passing them again
    // would print each of them twice.
    plan: rules.plan.groups.length ? { ...rules.plan, errors: [] } : undefined,
    withdrawn,
    withdrawnErrors: [],
  });

  const errors = [...new Set([...rules.errors, ...issues.errors])];
  if (errors.length) {
    process.stderr.write("This election cannot be counted as written:\n\n");
    for (const m of errors) process.stderr.write(`  - ${m}\n`);
    process.stderr.write("\nNothing was counted.\n");
    process.exit(1);
  }

  let result;
  try {
    result = stv(parsed.ballots, parsed.candidates, rules.options);
  } catch (e) {
    return fail(`The count stopped: ${(e as Error).message}`);
  }

  const reportOptions = {
    source: args.ballots,
    ballotDigest,
    rulesSource: args.rules,
    rulesDigest,
    title: rules.title ?? parsed.title,
    plan: rules.plan.groups.length ? rules.plan : undefined,
    warnings: [...rules.warnings, ...issues.warnings],
    fullCounts: args.counts,
  };

  const text = args.json
    ? jsonReport(result, reportOptions)
    : textReport(result, reportOptions);

  if (args.out) {
    writeFileSync(args.out, text);
    process.stderr.write(`Wrote ${args.out}\n`);
  } else {
    process.stdout.write(text);
  }
}

void main();
