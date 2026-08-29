import type { Electorate } from "../sim/generate";

/**
 * What the ballots look like, before anybody counts them.
 *
 * The parameters of the model are weights, not predictions: setting a group's
 * loyalty to 0.6 does not mean 60% of its voters will rank their own first. The
 * only way to know whether a configuration resembles the organisation being
 * modelled is to generate the ballots and look at them, which is what this is
 * for — a step between describing the electorate and counting it, so a
 * description that does not match the room can be corrected before the result
 * is read as if it meant something.
 *
 * Every figure here is observed from the ballots. None of it is a restatement
 * of what was typed in.
 */

export interface GroupPicture {
  id: string;
  name: string;
  /** Voters who identify with this group. */
  voters: number;
  votersPct: number;
  candidates: number;
  /** First preferences won by this group's candidates. */
  firstPrefs: number;
  firstPrefsPct: number;
  /**
   * First-preference share divided by share of the electorate. Above 1 means
   * the group draws more support than its own numbers; below 1 means it does
   * not hold its own people, or is being ranked lower by them.
   */
  index: number;
  /** Preferences at any rank, not just the first. */
  mentions: number;
  /** Share of this group's own voters who put one of its candidates first. */
  ownFirstPct: number;
  /** Candidates from this group that no ballot ranked anywhere. */
  neverRanked: number;
}

export interface CandidatePicture {
  index: number;
  name: string;
  group: string;
  firstPrefs: number;
  mentions: number;
  /** Mean rank across the ballots that ranked them; 0 if none did. */
  meanRank: number;
}

export interface BallotPicture {
  voters: number;
  candidates: number;
  /** Preferences actually expressed per ballot, on average. */
  meanDepth: number;
  /** Share of first preferences that crossed a group line. */
  crossoverPct: number;
  /** Ballots that never rank anyone outside the voter's own group. */
  insularBallots: number;
  insularPct: number;
  /** Candidates no ballot ranked at any position. */
  neverRanked: number;
  groups: GroupPicture[];
  /**
   * Where each group's first preferences went: `flow[voterGroup][candidateGroup]`
   * as a share of that group's voters. The diagonal is the loyalty the ballots
   * actually show, which is the figure to compare against what is known about
   * the real organisation — not the weight that was typed in.
   */
  flow: number[][];
  /** Strongest candidates by first preference, longest list first. */
  strongest: CandidatePicture[];
  /** Candidates with a first preference from nobody, if any. */
  weakest: CandidatePicture[];
}

const pct = (part: number, whole: number): number =>
  whole > 0 ? (part / whole) * 100 : 0;

export function ballotPicture(
  electorate: Electorate,
  topN = 12
): BallotPicture {
  const { ballots, candidates, groups, candidateGroup, voterGroup } = electorate;
  const M = candidates.length;
  const G = groups.length;
  const N = ballots.length;

  const firstPrefs = new Array<number>(M).fill(0);
  const mentions = new Array<number>(M).fill(0);
  const rankSum = new Array<number>(M).fill(0);
  const flowCount: number[][] = Array.from({ length: G }, () =>
    new Array<number>(G).fill(0)
  );
  const votersIn = new Array<number>(G).fill(0);
  const ownFirst = new Array<number>(G).fill(0);

  let expressed = 0;
  let insular = 0;

  ballots.forEach((row, v) => {
    const mine = voterGroup[v];
    votersIn[mine]++;

    let first = -1;
    let crossed = false;
    for (let j = 0; j < M; j++) {
      const rank = row[j];
      if (rank === 0) continue;
      expressed++;
      mentions[j]++;
      rankSum[j] += rank;
      if (candidateGroup[j] !== mine) crossed = true;
      if (rank === 1) first = j;
    }
    if (!crossed) insular++;
    if (first >= 0) {
      firstPrefs[first]++;
      const theirs = candidateGroup[first];
      flowCount[mine][theirs]++;
      if (theirs === mine) ownFirst[mine]++;
    }
  });

  const totalFirst = firstPrefs.reduce((s, v) => s + v, 0);
  let crossedFirst = 0;
  for (let g = 0; g < G; g++) {
    for (let h = 0; h < G; h++) if (g !== h) crossedFirst += flowCount[g][h];
  }

  const groupPictures: GroupPicture[] = groups.map((g, gi) => {
    const members = g.members;
    const gFirst = members.reduce((s, c) => s + firstPrefs[c], 0);
    const votersPct = pct(votersIn[gi], N);
    const firstPct = pct(gFirst, totalFirst);
    return {
      id: g.id,
      name: g.name,
      voters: votersIn[gi],
      votersPct,
      candidates: members.length,
      firstPrefs: gFirst,
      firstPrefsPct: firstPct,
      index: votersPct > 0 ? firstPct / votersPct : 0,
      mentions: members.reduce((s, c) => s + mentions[c], 0),
      ownFirstPct: pct(ownFirst[gi], votersIn[gi]),
      neverRanked: members.filter((c) => mentions[c] === 0).length,
    };
  });

  const groupName = (c: number) => groups[candidateGroup[c]]?.name ?? "—";
  const describe = (c: number): CandidatePicture => ({
    index: c,
    name: candidates[c],
    group: groupName(c),
    firstPrefs: firstPrefs[c],
    mentions: mentions[c],
    meanRank: mentions[c] > 0 ? rankSum[c] / mentions[c] : 0,
  });

  const byFirst = candidates
    .map((_, c) => c)
    .sort(
      (a, b) =>
        firstPrefs[b] - firstPrefs[a] ||
        mentions[b] - mentions[a] ||
        candidates[a].localeCompare(candidates[b])
    );

  return {
    voters: N,
    candidates: M,
    meanDepth: N > 0 ? expressed / N : 0,
    crossoverPct: pct(crossedFirst, totalFirst),
    insularBallots: insular,
    insularPct: pct(insular, N),
    neverRanked: mentions.filter((m) => m === 0).length,
    groups: groupPictures,
    flow: flowCount.map((row, g) =>
      row.map((n) => pct(n, votersIn[g]))
    ),
    strongest: byFirst.slice(0, topN).map(describe),
    weakest: byFirst
      .filter((c) => firstPrefs[c] === 0)
      .slice(0, topN)
      .map(describe),
  };
}
