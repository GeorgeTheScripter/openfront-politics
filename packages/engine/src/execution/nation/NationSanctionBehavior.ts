import { Relation } from "@openfront/engine-api/game/GameTypes";
import { Game, Player } from "../../game/Game";
import { canVoteOnSanctions, castSanctionVote } from "../../game/Politics";
import { findLandLeader } from "./NationUtils";

/** Positive: for sanctions. Negative: against. */
function score(game: Game, me: Player, aggressor: Player): number {
  const vote = aggressor.politics.vote!;
  let total = 1; // a nuclear strike is condemned by default
  if (me.isAlliedWith(aggressor) || me.isOnSameTeam(aggressor)) total -= 3;
  if (me.allies().some((a) => vote.yes.includes(a.smallID()))) total += 2;
  const relation = me.relation(aggressor);
  if (relation < Relation.Neutral) total += 2;
  if (relation === Relation.Friendly) total -= 1;
  if (aggressor.reputation() < 70) total += 1;
  if (findLandLeader(game) === aggressor) total += 2;
  return total;
}

export function voteOnSanctions(game: Game, me: Player): void {
  for (const aggressor of game.players()) {
    const vote = aggressor.politics.vote;
    if (vote === null || !canVoteOnSanctions(me, aggressor)) continue;
    const id = me.smallID();
    if (vote.yes.includes(id) || vote.no.includes(id)) continue;
    const total = score(game, me, aggressor);
    if (total !== 0) castSanctionVote(game, me, aggressor, total > 0);
  }
}
