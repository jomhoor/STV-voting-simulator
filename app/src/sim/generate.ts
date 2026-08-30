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
  /**
   * How strongly this group's own voters favour its own candidates, 0..1.
   *
   * Per group rather than per electorate, because a hardline party and a loose
   * caucus are a normal thing to have in the same room, and a single figure for
   * everyone cannot describe it. Falls back to `blocLoyalty` when unset.
   */
  loyalty?: number;
  /**
   * How many of this group's candidates are widely known in their own right.
   *
   * The first `prominent` candidates of the group carry an extra pull that does
   * not depend on anyone's group. This is what makes an unorganised field
   * expressible: no bloc discipline at all, but a handful of names everybody
   * recognises.
   */
  prominent?: number;
  /**
   * How closely this group's voters agree on the **order** of its own
   * candidates, 0..1.
   *
   * Loyalty says a bloc prefers its own people; it does not say the bloc agrees
   * on which of them comes first. A party that circulates a ranked slate gets
   * both, and the difference matters more than it looks: when everyone writes
   * the same name at the top, that name clears the quota on the first count
   * and the ballots are spent immediately. When each member orders the same
   * people to their own taste, the group's vote spreads thin and is decided by
   * transfers instead. At 0 the order is private taste; at 1 every voter
   * follows the same list from the top down.
   */
  slate?: number;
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
   * How receptive each group's voters are to each other group's candidates:
   * `affinity[voterGroup][candidateGroup]`, from -1 to 1.
   *
   * Deliberately **asymmetric**, and that is the whole reason it is a matrix
   * rather than one number per group. A large party's voters may be perfectly
   * willing to rank a small group's candidates while that small group's voters
   * refuse the large party outright; collapsing the pair into a single figure
   * makes exactly this situation inexpressible, and it is the usual one.
   *
   * 0 is indifference — the group carries no weight either way, which is what
   * the model did before this existed. 1 treats them as one's own. Negative is
   * hostility: the candidate is pushed *down* the ballot for being what they
   * are, which is not the same as being ignored.
   *
   * The diagonal is unused; a group's feeling about itself is its `loyalty`.
   * Rows may be short or missing, and anything absent is read as 0.
   */
  affinity?: number[][];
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
  /**
   * Candidates vote in their own election and rank themselves first, alongside
   * `voters − candidates` ordinary members who do not stand.
   *
   * This is the ordinary shape of an internal election and it is not the same
   * as either extreme. When most of the electorate is standing, a candidate's
   * own first preference is a fixed block of the quota that costs nothing to
   * obtain, and the smaller the quota the larger that block looms — which is
   * exactly the regime a body elects itself in. `selfVoting` is the limiting
   * case where nobody but the candidates votes.
   */
  candidatesVote?: boolean;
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
const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));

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

  // A named few stand out regardless of anyone's group. The boost is a whole
  // unit on a scale whose ordinary variation spans one unit, so being known by
  // name is worth more than being the luckiest draw among the unknown.
  const prominent = new Array<boolean>(M).fill(false);
  config.groups.forEach((spec, gi) => {
    const wanted = Math.max(0, Math.floor(spec.prominent ?? 0));
    const members = groups[gi].members;
    for (let k = 0; k < Math.min(wanted, members.length); k++) {
      prominent[members[k]] = true;
    }
  });

  // Candidates may vote in their own election. In the limiting case they are
  // the whole electorate; otherwise ordinary members make up the rest.
  const selfVoting = config.selfVoting === true;
  const candidatesVote = selfVoting || config.candidatesVote === true;
  const nVoters = selfVoting ? M : config.voters;

  if (candidatesVote && nVoters < M) {
    throw new Error(
      `${nVoters} voters but ${M} candidates: every candidate votes, so there cannot be fewer voters than candidates.`
    );
  }

  const voterGroup: number[] = [];
  if (candidatesVote) {
    // Voter i < M is candidate i, and belongs to that candidate's group.
    for (let i = 0; i < M; i++) voterGroup.push(candidateGroup[i]);
  }
  if (!candidatesVote || nVoters > M) {
    // Assign voters to groups in proportion to the declared shares. With no
    // shares declared at all, spread them evenly rather than dumping the whole
    // electorate into whichever group the search happens to end on.
    const declared = config.equalVoterShares
      ? config.groups.map(() => 0)
      : config.groups.map((g) => Math.max(0, g.voterShare));
    const declaredTotal = declared.reduce((s, v) => s + v, 0);
    const shares = declaredTotal > 0 ? declared : declared.map(() => 1);
    const shareTotal = declaredTotal > 0 ? declaredTotal : shares.length;

    // The members who are not standing; when nobody stands, that is everyone.
    const ordinary = candidatesVote ? nVoters - M : nVoters;
    for (let i = 0; i < ordinary; i++) {
      let r = rng.next() * shareTotal;
      let gi = 0;
      for (; gi < shares.length - 1; gi++) {
        if (r < shares[gi]) break;
        r -= shares[gi];
      }
      voterGroup.push(gi);
    }
  }

  // Each group's own pull. A group that declares nothing falls back to the
  // electorate-wide figure, so a configuration written before per-group
  // loyalty existed still means what it meant.
  const G = config.groups.length;
  const loyaltyWeight = config.groups.map(
    (spec) => (spec.loyalty ?? config.blocLoyalty) * 5
  );

  // How each group's voters feel about each other group. Anything not stated is
  // indifference, which is what the model assumed before the matrix existed.
  const affinity: number[][] = Array.from({ length: G }, (_, g) =>
    Array.from({ length: G }, (_, h) => {
      if (g === h) return 1;
      const v = config.affinity?.[g]?.[h];
      return Number.isFinite(v) ? clamp(v as number, -1, 1) : 0;
    })
  );

  // Each group's agreed running order, and where each of its candidates sits
  // in it. The order is the group's own quality ranking, which is what a
  // selection meeting would plausibly produce.
  const slateWeight = config.groups.map((spec) => (spec.slate ?? 0) * 5);
  const slateBonus = new Array<number>(M).fill(0);
  groups.forEach((g, gi) => {
    const size = Math.max(1, g.members.length);
    [...g.members]
      .sort((a, b) => quality[b] - quality[a])
      .forEach((c, pos) => {
        slateBonus[c] = 1 - pos / size;
      });
    void gi;
  });

  const qualityWeight = config.qualitySpread * 5;
  const depth = Math.min(Math.max(1, Math.floor(config.rankingDepth)), M);

  const ballots: Ballots = [];
  for (let i = 0; i < nVoters; i++) {
    const mine = voterGroup[i];
    const scored = Array.from({ length: M }, (_, j) => ({
      j,
      // Private taste is the U(0,1) term; the other two are systematic.
      // The group term is the voter's own partisanship, scaled by how they
      // feel about the group the candidate belongs to. A voter with no
      // partisanship is unmoved by either, which is right: someone who does
      // not care about parties has no one to be hostile towards.
      score:
        loyaltyWeight[mine] * affinity[mine][candidateGroup[j]] +
        // The slate applies only within the voter's own group: it is a running
        // order the group agreed on, not an opinion about anyone else.
        (candidateGroup[j] === mine ? slateWeight[mine] * slateBonus[j] : 0) +
        qualityWeight * (quality[j] + (prominent[j] ? 1 : 0)) +
        rng.next(),
    }));
    scored.sort((a, b) => b.score - a.score);

    // A candidate who votes puts themselves first, then fills the rest in
    // score order. Voters i >= M are members who are not standing.
    const ordering =
      candidatesVote && i < M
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
