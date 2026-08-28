import { Rng } from "../stv/rng";
import type { Ballots, Group } from "../stv/types";

export interface GroupSpec {
  id: string;
  name: string;
  /** Short code used to build candidate names, e.g. "W" -> W01, W02... */
  code: string;
  /** How many candidates stand from this group. */
  candidates: number;
  /** Reserved-seat floor for this group. */
  minSeats: number;
  /** Share of the electorate that identifies with this group, 0..1. */
  voterShare: number;
}

export interface SimConfig {
  voters: number;
  seats: number;
  groups: GroupSpec[];
  /**
   * How strongly voters favour candidates from their own group, 0..1.
   * At 0 the electorate ignores group entirely; at 1 it votes strictly along
   * group lines.
   */
  blocLoyalty: number;
  /**
   * How much candidates differ in general appeal, 0..1. At 0 every candidate is
   * equally attractive and outcomes turn on noise alone, which produces many
   * ties; at 1 a clear pecking order dominates.
   */
  qualitySpread: number;
  /** How many candidates each voter ranks. */
  rankingDepth: number;
  /**
   * Ignore the declared `voterShare` of each group and spread the electorate
   * evenly across them. Declaring shares is optional: an organisation that does
   * not know its own composition should say so rather than invent numbers.
   */
  equalVoterShares?: boolean;
  /**
   * When true the candidates *are* the electorate: there is one voter per
   * candidate, each ranks themselves first, then the rest. `voters` and the
   * per-group `voterShare` are ignored, since both follow from the candidates.
   */
  selfVoting?: boolean;
  /** Seed for ballot generation (separate from the tie-break seed). */
  seed: number;
}

export interface Electorate {
  ballots: Ballots;
  candidates: string[];
  groups: Group[];
  /** Group index of each candidate. */
  candidateGroup: number[];
  /** Group index each voter identifies with. */
  voterGroup: number[];
}

/**
 * Build a synthetic electorate.
 *
 * Each voter scores every candidate as a mix of three things: whether the
 * candidate is from the voter's own group, the candidate's general appeal
 * (shared across all voters, so popularity is correlated), and private taste.
 * The voter then ranks their top `rankingDepth` candidates.
 */
export function generateElectorate(config: SimConfig): Electorate {
  const rng = new Rng(config.seed);

  const candidates: string[] = [];
  const candidateGroup: number[] = [];
  const groups: Group[] = [];

  config.groups.forEach((spec, gi) => {
    const members: number[] = [];
    const width = String(spec.candidates).length;
    for (let i = 0; i < spec.candidates; i++) {
      members.push(candidates.length);
      candidateGroup.push(gi);
      candidates.push(`${spec.code}${String(i + 1).padStart(width, "0")}`);
    }
    groups.push({
      id: spec.id,
      name: spec.name,
      members,
      minSeats: spec.minSeats,
    });
  });

  const M = candidates.length;
  if (M === 0) throw new Error("No candidates: every group is empty.");

  // Shared appeal, so some candidates are broadly stronger than others.
  const quality = Array.from({ length: M }, () => rng.next());

  // When the candidates are the electorate there is exactly one voter per
  // candidate, and each shares that candidate's group.
  const selfVoting = config.selfVoting === true;
  const nVoters = selfVoting ? M : config.voters;

  const voterGroup: number[] = [];
  if (selfVoting) {
    for (let i = 0; i < M; i++) voterGroup.push(candidateGroup[i]);
  } else {
    // Assign voters to groups in proportion to the declared shares. With no
    // shares declared at all, spread them evenly rather than dumping the whole
    // electorate into whichever group the search happens to end on.
    const declared = config.equalVoterShares
      ? config.groups.map(() => 0)
      : config.groups.map((g) => Math.max(0, g.voterShare));
    const declaredTotal = declared.reduce((s, v) => s + v, 0);
    const shares = declaredTotal > 0 ? declared : declared.map(() => 1);
    const shareTotal = declaredTotal > 0 ? declaredTotal : shares.length;

    for (let i = 0; i < nVoters; i++) {
      let r = rng.next() * shareTotal;
      let gi = 0;
      for (; gi < shares.length - 1; gi++) {
        if (r < shares[gi]) break;
        r -= shares[gi];
      }
      voterGroup.push(gi);
    }
  }

  const loyaltyWeight = config.blocLoyalty * 5;
  const qualityWeight = config.qualitySpread * 5;
  const depth = Math.min(Math.max(1, Math.floor(config.rankingDepth)), M);

  const ballots: Ballots = [];
  for (let i = 0; i < nVoters; i++) {
    const mine = voterGroup[i];
    const scored = Array.from({ length: M }, (_, j) => ({
      j,
      // Private taste is the U(0,1) term; the other two are systematic.
      score:
        (candidateGroup[j] === mine ? loyaltyWeight : 0) +
        qualityWeight * quality[j] +
        rng.next(),
    }));
    scored.sort((a, b) => b.score - a.score);

    // Self-voters put themselves first, then fill the rest in score order.
    const ordering = selfVoting
      ? [i, ...scored.map((s) => s.j).filter((j) => j !== i)]
      : scored.map((s) => s.j);

    const ballot = new Array<number>(M).fill(0);
    for (let k = 0; k < depth; k++) ballot[ordering[k]] = k + 1;
    ballots.push(ballot);
  }

  return { ballots, candidates, groups, candidateGroup, voterGroup };
}

/** The default scenario: 100 voters, 72 candidates, three groups, 12 seats. */
export function defaultConfig(): SimConfig {
  return {
    voters: 100,
    seats: 12,
    groups: [
      {
        id: "women",
        name: "Women",
        code: "W",
        candidates: 30,
        minSeats: 4,
        voterShare: 0.5,
      },
      {
        id: "men",
        name: "Men",
        code: "M",
        candidates: 30,
        minSeats: 0,
        voterShare: 0.4,
      },
      {
        id: "bloc",
        name: "Minority bloc",
        code: "B",
        candidates: 12,
        minSeats: 2,
        voterShare: 0.1,
      },
    ],
    blocLoyalty: 0.6,
    qualitySpread: 0.5,
    rankingDepth: 10,
    seed: 20260814,
  };
}
