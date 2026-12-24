export const MAX_REPUTATION = 100;

export interface SanctionVote {
  endsAt: number;
  yes: number[]; // smallIDs
  no: number[];
}

/** Plain data only, so snapshots copy it as is. */
export interface PoliticsState {
  reputation: number;
  reputationTick: number;
  sanctionedUntil: number;
  surchargeUntil: number;
  supporters: number[]; // smallIDs of players refusing to trade
  vote: SanctionVote | null;
}

export function newPolitics(): PoliticsState {
  return {
    reputation: MAX_REPUTATION,
    reputationTick: 0,
    sanctionedUntil: -1,
    surchargeUntil: -1,
    supporters: [],
    vote: null,
  };
}

export function copyPolitics(s: PoliticsState): PoliticsState {
  return {
    reputation: s.reputation,
    reputationTick: s.reputationTick,
    sanctionedUntil: s.sanctionedUntil,
    surchargeUntil: s.surchargeUntil,
    supporters: [...s.supporters],
    vote:
      s.vote === null
        ? null
        : { endsAt: s.vote.endsAt, yes: [...s.vote.yes], no: [...s.vote.no] },
  };
}

export function reputationAt(
  s: PoliticsState,
  tick: number,
  recoveryTicks: number,
): number {
  const recovered = Math.floor((tick - s.reputationTick) / recoveryTicks);
  return Math.min(MAX_REPUTATION, s.reputation + recovered);
}

export function changeReputation(
  s: PoliticsState,
  tick: number,
  delta: number,
  recoveryTicks: number,
): void {
  const next = reputationAt(s, tick, recoveryTicks) + delta;
  s.reputation = Math.max(0, Math.min(MAX_REPUTATION, next));
  s.reputationTick = tick;
}
