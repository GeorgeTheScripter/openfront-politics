import { PlayerType } from "@openfront/engine-api/game/GameTypes";
import { Game, Player } from "@openfront/engine/game/Game";
import { playerInfo, setup } from "./util/Setup";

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
