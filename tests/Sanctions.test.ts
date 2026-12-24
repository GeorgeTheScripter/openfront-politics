import { PlayerType, UnitType } from "@openfront/engine-api/game/GameTypes";
import { AllianceRequestExecution } from "@openfront/engine/execution/alliance/AllianceRequestExecution";
import { voteOnSanctions } from "@openfront/engine/execution/nation/NationSanctionBehavior";
import { NukeExecution } from "@openfront/engine/execution/NukeExecution";
import { SanctionVoteExecution } from "@openfront/engine/execution/SanctionVoteExecution";
import { Game, Player } from "@openfront/engine/game/Game";
import {
  castSanctionVote,
  reportNuclearStrike,
} from "@openfront/engine/game/Politics";
import { playerInfo, setup } from "./util/Setup";
import { expectSnapshotRoundTrip } from "./util/Snapshot";

let game: Game;
let aggressor: Player;
let victim: Player;
let third: Player;

function claim(p: Player, row: number, count: number) {
  for (let x = 0; x < count; x++) p.conquer(game.ref(x, row));
}

function ticks(n: number) {
  for (let i = 0; i < n; i++) game.executeNextTick();
}

beforeEach(async () => {
  game = await setup("plains", { instantBuild: true }, [
    playerInfo("aggressor", PlayerType.Human),
    playerInfo("victim", PlayerType.Human),
    playerInfo("third", PlayerType.Nation),
  ]);
  aggressor = game.player("aggressor");
  victim = game.player("victim");
  third = game.player("third");
  claim(aggressor, 0, 5);
  claim(victim, 10, 10);
  claim(third, 20, 20);
});

describe("Reputation", () => {
  test("starts at 100, drops on betrayal and recovers", () => {
    expect(aggressor.reputation()).toBe(100);
    aggressor.markTraitor();
    expect(aggressor.reputation()).toBe(60);
    ticks(1000);
    expect(aggressor.reputation()).toBe(70);
    ticks(5000);
    expect(aggressor.reputation()).toBe(100);
  });
});

describe("Sanctions vote", () => {
  test("strike opens a vote with the victim already in favour", () => {
    reportNuclearStrike(game, aggressor, victim);
    expect(aggressor.politics.vote?.yes).toEqual([victim.smallID()]);
    expect(aggressor.reputation()).toBe(90);
  });

  test("passes when the weight for is larger", () => {
    reportNuclearStrike(game, aggressor, victim);
    castSanctionVote(game, third, aggressor, true);
    ticks(201);
    expect(aggressor.politics.vote).toBeNull();
    expect(aggressor.isSanctioned()).toBe(true);
    expect(aggressor.isSanctionedBy(third)).toBe(true);
  });

  test("fails when a bigger state votes against", () => {
    reportNuclearStrike(game, aggressor, victim);
    castSanctionVote(game, third, aggressor, false);
    ticks(201);
    expect(aggressor.isSanctioned()).toBe(false);
  });

  test("ignores the aggressor's own vote and a second vote", () => {
    reportNuclearStrike(game, aggressor, victim);
    castSanctionVote(game, aggressor, aggressor, false);
    castSanctionVote(game, victim, aggressor, false);
    expect(aggressor.politics.vote?.no).toEqual([]);
  });

  test("sanctions expire and a new strike extends them", () => {
    reportNuclearStrike(game, aggressor, victim);
    ticks(1000);
    reportNuclearStrike(game, aggressor, victim);
    ticks(1500);
    expect(aggressor.isSanctioned()).toBe(true);
    ticks(400);
    expect(aggressor.isSanctioned()).toBe(false);
  });

  test("a launched bomb triggers the vote", () => {
    aggressor.addGold(10_000_000n);
    aggressor.buildUnit(UnitType.MissileSilo, game.ref(0, 0), {});
    game.addExecution(
      new NukeExecution(UnitType.AtomBomb, aggressor, game.ref(0, 10), null),
    );
    ticks(3);
    expect(aggressor.politics.vote).not.toBeNull();
  });

  test("survives a snapshot", async () => {
    reportNuclearStrike(game, aggressor, victim);
    await expectSnapshotRoundTrip(game, "plains", 30);
  });
});

describe("Politics in player updates", () => {
  test("carries the vote and reputation", () => {
    game.executeNextTick();
    reportNuclearStrike(game, aggressor, victim);
    const update = (aggressor as any).toFullUpdate();
    expect(update.politics.reputation).toBe(90);
    expect(update.politics.vote.yes).toEqual([victim.smallID()]);
  });
});

describe("Sanction effects", () => {
  function sanction() {
    reportNuclearStrike(game, aggressor, victim);
    castSanctionVote(game, third, aggressor, true);
    ticks(201);
  }

  test("supporters stop trading", () => {
    sanction();
    expect(aggressor.canTrade(third)).toBe(false);
    expect(third.canTrade(aggressor)).toBe(false);
    expect(victim.canTrade(third)).toBe(true);
  });

  test("nukes are banned, then cost double", () => {
    const cost = () => game.unitInfo(UnitType.AtomBomb).cost(game, aggressor);
    const bomb = () => aggressor.canBuild(UnitType.AtomBomb, game.ref(0, 10));
    aggressor.addGold(10_000_000n);
    aggressor.buildUnit(UnitType.MissileSilo, game.ref(0, 0), {});
    ticks(1);
    expect(bomb()).not.toBe(false);
    sanction();
    expect(bomb()).toBe(false);
    ticks(1800);
    expect(bomb()).not.toBe(false);
    expect(cost()).toBe(1_500_000n);
    ticks(1800);
    expect(cost()).toBe(750_000n);
  });

  test("troops grow slower", () => {
    const before = game.config().troopIncreaseRate(aggressor);
    sanction();
    const after = game.config().troopIncreaseRate(aggressor);
    expect(after / before).toBeCloseTo(0.75, 1);
  });
});

describe("SanctionVoteExecution", () => {
  test("records the vote", () => {
    reportNuclearStrike(game, aggressor, victim);
    game.addExecution(new SanctionVoteExecution(third, aggressor.id(), false));
    ticks(2);
    expect(aggressor.politics.vote?.no).toEqual([third.smallID()]);
  });
});

describe("Nation sanction votes", () => {
  test("a neutral nation condemns the strike", () => {
    reportNuclearStrike(game, aggressor, victim);
    voteOnSanctions(game, third);
    expect(aggressor.politics.vote?.yes).toContain(third.smallID());
  });

  test("an ally stands by the aggressor", () => {
    game.addExecution(new AllianceRequestExecution(aggressor, third.id()));
    ticks(1);
    game.addExecution(new AllianceRequestExecution(third, aggressor.id()));
    ticks(2);
    expect(third.isAlliedWith(aggressor)).toBe(true);
    reportNuclearStrike(game, aggressor, victim);
    voteOnSanctions(game, third);
    expect(aggressor.politics.vote?.no).toContain(third.smallID());
  });
});
