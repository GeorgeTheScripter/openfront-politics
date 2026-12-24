import { MessageType, PlayerType } from "@openfront/engine-api/game/GameTypes";
import type { Game, Player } from "./Game";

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

export function canVoteOnSanctions(voter: Player, aggressor: Player): boolean {
  return (
    voter !== aggressor && voter.isAlive() && voter.type() !== PlayerType.Bot
  );
}

function announce(
  game: Game,
  aggressor: Player,
  key: string,
  type: MessageType,
): void {
  // focusPlayerID lets the client re-resolve the name (Anonymous Names).
  game.displayMessage(
    key,
    type,
    null,
    undefined,
    { name: aggressor.displayName() },
    undefined,
    aggressor.id(),
  );
}

export function reportNuclearStrike(
  game: Game,
  aggressor: Player,
  victim: Player,
): void {
  if (game.config().gameConfig().tutorial) return;
  if (aggressor === victim || aggressor.isOnSameTeam(victim)) return;
  const config = game.config();
  const s = aggressor.politics;
  const now = game.ticks();
  if (aggressor.isSanctioned()) {
    s.sanctionedUntil = now + config.sanctionDuration();
    s.surchargeUntil = s.sanctionedUntil + config.sanctionDuration();
    return;
  }
  if (s.vote !== null) return;
  changeReputation(
    s,
    now,
    -config.reputationStrikePenalty(),
    config.reputationRecoveryTicks(),
  );
  s.vote = { endsAt: now + config.sanctionVoteDuration(), yes: [], no: [] };
  if (canVoteOnSanctions(victim, aggressor)) s.vote.yes.push(victim.smallID());
  announce(game, aggressor, "sanctions.started", MessageType.ALLIANCE_REQUEST);
}

export function castSanctionVote(
  game: Game,
  voter: Player,
  aggressor: Player,
  support: boolean,
): void {
  const vote = aggressor.politics.vote;
  if (vote === null || !canVoteOnSanctions(voter, aggressor)) return;
  const id = voter.smallID();
  if (vote.yes.includes(id) || vote.no.includes(id)) return;
  (support ? vote.yes : vote.no).push(id);
}

export function tickSanctions(game: Game, aggressor: Player): void {
  const s = aggressor.politics;
  const vote = s.vote;
  if (vote === null || game.ticks() < vote.endsAt) return;
  s.vote = null;
  const weight = (ids: number[]) =>
    ids.reduce((sum, id) => {
      const p = game.playerBySmallID(id);
      return p.isPlayer() ? sum + p.numTilesOwned() : sum;
    }, 0);
  if (weight(vote.yes) > weight(vote.no)) {
    const config = game.config();
    s.supporters = [...vote.yes];
    s.sanctionedUntil = game.ticks() + config.sanctionDuration();
    s.surchargeUntil = s.sanctionedUntil + config.sanctionDuration();
    announce(
      game,
      aggressor,
      "sanctions.status_passed",
      MessageType.ALLIANCE_BROKEN,
    );
  } else {
    announce(
      game,
      aggressor,
      "sanctions.status_failed",
      MessageType.ALLIANCE_REJECTED,
    );
  }
}
