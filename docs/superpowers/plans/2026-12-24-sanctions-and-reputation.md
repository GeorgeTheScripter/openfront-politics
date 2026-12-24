# Репутация и санкции: Implementation Plan (этап 1, часть 1 из 2)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** После ядерного удара государства голосуют за санкции против агрессора; у каждого государства есть репутация, которую учитывают боты.

**Architecture:** Всё состояние — простые данные `PoliticsState` на `PlayerImpl` (числа и smallID, без ссылок на объекты), логика — чистые функции в `game/Politics.ts`, итоги голосования подводит `GameImpl.executeNextTick`. Клиент получает один срез `PlayerUpdate.politics` и показывает панель голосования.

**Tech Stack:** TypeScript, Zod, Vitest, Lit + Tailwind.

**Часть 2** (отдельный план после проверки части 1): пакты о ненападении и военные союзы.

## Global Constraints

- Движок детерминирован: без `Math.random`, `Date.now`, `Math.pow/exp/log`, без `structuredClone`.
- Любое изменение в `packages/engine*` сопровождается тестом.
- Тексты интерфейса только через `translateText()`; ключи только в `resources/lang/en.json`, по алфавиту. `CLAUDE.md` репозитория запрещает менять другие файлы переводов (их ведёт Crowdin), поэтому `ru.json` не трогаем без решения владельца форка.
- Новый intent добавляется **в конец** `discriminatedUnion` (бинарный формат позиционный).
- Числа правил (10 тиков = 1 секунда): голосование 200, санкции 1800, надбавка к цене ×2 ещё 1800 после санкций, рост войск под санкциями ×0.75, репутация 100, предательство −40, ядерный удар −10, восстановление +1 за 100 тиков, «плохая репутация» < 50.
- Перед каждой командой: `export PATH="/c/test/node24-portable/node-v24.24.0-win-x64:$PATH"` (Git Bash), рабочая папка `c:/test/openfront-politics`.

## Файлы

| Файл | Ответственность |
| --- | --- |
| `packages/engine/src/game/Politics.ts` (новый) | репутация, удар, голосование, итог |
| `packages/engine/src/execution/SanctionVoteExecution.ts` (новый) | голос игрока из intent |
| `packages/engine/src/execution/nation/NationSanctionBehavior.ts` (новый) | как голосуют боты |
| `src/client/hud/layers/SanctionsPanel.ts` (новый) | панель голосования и статуса |
| `PlayerImpl.ts`, `Game.ts`, `GameImpl.ts`, `Config.ts`, `EngineConfig.ts`, `NukeExecution.ts`, `MIRVExecution.ts` | точки подключения |

---

### Task 1: Репутация

**Files:**
- Create: `packages/engine/src/game/Politics.ts`
- Modify: `packages/engine-lib/src/configuration/Config.ts` (рядом с `traitorDuration()`, строка ~108)
- Modify: `packages/engine/src/game/PlayerImpl.ts` (поля ~161, `markTraitor` ~909, `snapshot`/`restoreSnapshot` ~2011–2160, `PlayerSnapshot` ~2165)
- Modify: `packages/engine/src/game/Game.ts` (интерфейс `Player`, ~456)
- Test: `tests/Sanctions.test.ts`

**Interfaces — Produces:** `PoliticsState`, `newPolitics()`, `copyPolitics(s)`, `changeReputation(s, tick, delta, recovery)`, `reputationAt(s, tick, recovery)`, `Player.politics`, `Player.reputation()`.

- [ ] **Step 1: Ветка**

```bash
git switch -c politics
```

- [ ] **Step 2: Падающий тест** — `tests/Sanctions.test.ts`

```ts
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
```

Если `markTraitor` нет в интерфейсе `Player`, добавить `markTraitor(): void;` в `Game.ts`.

- [ ] **Step 3:** `npx vitest tests/Sanctions.test.ts --run` → FAIL (`reputation is not a function`).

- [ ] **Step 4: Правила** — в `Config.ts` после `traitorDuration()`:

```ts
  sanctionVoteDuration(): number {
    return 20 * 10;
  }
  sanctionDuration(): number {
    return 180 * 10;
  }
  sanctionNukeCostMultiplier(): number {
    return 2;
  }
  sanctionTroopGrowthMultiplier(): number {
    return 0.75;
  }
  reputationBetrayalPenalty(): number {
    return 40;
  }
  reputationStrikePenalty(): number {
    return 10;
  }
  reputationRecoveryTicks(): number {
    return 100;
  }
  reputationDistrustThreshold(): number {
    return 50;
  }
```

- [ ] **Step 5: Состояние** — `packages/engine/src/game/Politics.ts`

```ts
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
```

- [ ] **Step 6: PlayerImpl**

Поле рядом с `markedTraitorTick`:

```ts
  politics: PoliticsState = newPolitics();
```

Методы рядом с `isTraitor()`:

```ts
  reputation(): number {
    return reputationAt(
      this.politics,
      this.mg.ticks(),
      this.mg.config().reputationRecoveryTicks(),
    );
  }
```

В `markTraitor()` добавить последней строкой:

```ts
    changeReputation(
      this.politics,
      this.mg.ticks(),
      -this.mg.config().reputationBetrayalPenalty(),
      this.mg.config().reputationRecoveryTicks(),
    );
```

В `snapshot()` добавить `politics: copyPolitics(this.politics),`; в `restoreSnapshot()` — `this.politics = copyPolitics(s.politics);`. В `PlayerSnapshot`: `version: 3`, миграция и поле схемы:

```ts
    2: (d) => ({ ...d, politics: newPolitics() }),
```

```ts
    politics: z.object({
      reputation: zInt(),
      reputationTick: zInt(),
      sanctionedUntil: zInt(),
      surchargeUntil: zInt(),
      supporters: z.array(zInt()),
      vote: z
        .object({ endsAt: zInt(), yes: z.array(zInt()), no: z.array(zInt()) })
        .nullable(),
    }),
```

Импорт в `PlayerImpl.ts`:

```ts
import {
  changeReputation,
  copyPolitics,
  newPolitics,
  PoliticsState,
  reputationAt,
} from "./Politics";
```

В `Game.ts`, интерфейс `Player`:

```ts
  readonly politics: PoliticsState;
  reputation(): number;
```

и `import type { PoliticsState } from "./Politics";`.

- [ ] **Step 7:** `npx vitest tests/Sanctions.test.ts --run` → PASS. `npx vitest tests/core/snapshot --run` → PASS.

- [ ] **Step 8: Commit**

```bash
git add packages tests/Sanctions.test.ts
git commit -m "feat: add player reputation"
```

---

### Task 2: Удар, голосование, итог

**Files:**
- Modify: `packages/engine/src/game/Politics.ts`, `PlayerImpl.ts`, `Game.ts`, `GameImpl.ts` (`executeNextTick`, перед циклом по `_playersBySmallID`, ~679)
- Modify: `packages/engine/src/execution/NukeExecution.ts` (~287), `MIRVExecution.ts` (~150)
- Test: `tests/Sanctions.test.ts`

**Interfaces — Produces:** `reportNuclearStrike(game, aggressor, victim)`, `castSanctionVote(game, voter, aggressor, support)`, `canVoteOnSanctions(voter, aggressor)`, `tickSanctions(game, aggressor)`, `Player.isSanctioned()`, `Player.isSanctionedBy(other)`, `Player.nukeCostMultiplier()`.

- [ ] **Step 1: Падающие тесты** — дописать в `tests/Sanctions.test.ts` (импорты наверх)

```ts
import { UnitType } from "@openfront/engine-api/game/GameTypes";
import { NukeExecution } from "@openfront/engine/execution/NukeExecution";
import {
  castSanctionVote,
  reportNuclearStrike,
} from "@openfront/engine/game/Politics";
import { expectSnapshotRoundTrip } from "./util/Snapshot";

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
```

- [ ] **Step 2:** `npx vitest tests/Sanctions.test.ts --run` → FAIL (нет экспорта `reportNuclearStrike`).

- [ ] **Step 3: Логика** — добавить в `Politics.ts`

```ts
import { MessageType, PlayerType } from "@openfront/engine-api/game/GameTypes";
import type { Game, Player } from "./Game";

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
  game.displayMessage(key, type, null, undefined, {
    name: aggressor.displayName(),
  });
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
    announce(game, aggressor, "sanctions.status_passed", MessageType.ALLIANCE_BROKEN);
  } else {
    announce(game, aggressor, "sanctions.status_failed", MessageType.ALLIANCE_REJECTED);
  }
}
```

- [ ] **Step 4: Методы игрока** — `PlayerImpl.ts`, рядом с `reputation()`:

```ts
  isSanctioned(): boolean {
    return this.mg.ticks() < this.politics.sanctionedUntil;
  }

  isSanctionedBy(other: Player): boolean {
    return (
      this.isSanctioned() && this.politics.supporters.includes(other.smallID())
    );
  }

  nukeCostMultiplier(): number {
    return this.mg.ticks() < this.politics.surchargeUntil
      ? this.mg.config().sanctionNukeCostMultiplier()
      : 1;
  }
```

Те же три сигнатуры — в интерфейс `Player` (`Game.ts`).

- [ ] **Step 5: Подключение**

`GameImpl.executeNextTick`, сразу после `this.removeInactiveExecutions();`:

```ts
    for (const player of this._playersBySmallID) {
      tickSanctions(this, player);
    }
```

`NukeExecution.ts`: внутри блока `if (this.nuke.type() !== UnitType.MIRVWarhead && !this.freeLaunch)` **перед** `this.maybeBreakAlliances(...)` добавить `this.reportStrike();`, и метод класса:

```ts
  /** Everyone the blast hits counts, so aiming just off a border doesn't help. */
  private reportStrike() {
    const hit = listNukeBreakAlliance({
      game: this.mg,
      targetTile: this.dst,
      magnitude: this.mg.config().nukeMagnitudes(this.nuke!.type()),
      threshold: this.mg
        .config()
        .nukeAllianceBreakThreshold(this.nuke!.type()),
    });
    const owner = this.mg.owner(this.dst);
    const ids = owner.isPlayer() ? [owner.smallID(), ...hit] : [...hit];
    for (const id of ids) {
      const victim = this.mg.playerBySmallID(id);
      if (victim.isPlayer() && victim !== this.player) {
        reportNuclearStrike(this.mg, this.player, victim);
        return;
      }
    }
  }
```

`MIRVExecution.ts`, внутри `if (this.targetPlayer.isPlayer()) {` последней строкой:

```ts
        reportNuclearStrike(this.mg, this.player, this.targetPlayer);
```

В обоих файлах и в `GameImpl.ts` импортировать нужную функцию из `../game/Politics` (в `GameImpl.ts` — `./Politics`).

- [ ] **Step 6:** `npx vitest tests/Sanctions.test.ts --run` → PASS.

- [ ] **Step 7: Commit** `git add packages tests && git commit -m "feat: sanctions vote after nuclear strikes"`

---

### Task 3: Срез политики для клиента

**Files:**
- Modify: `packages/engine-api/src/game/GameUpdates.ts` (~279), `packages/engine-api/src/game/ReadViews.ts`
- Modify: `packages/engine/src/game/PlayerImpl.ts` (`toFullUpdate`, ~412), `GameUpdateUtils.ts`
- Modify: `src/client/view/PlayerView.ts` (конструктор ~84, `applyUpdate` ~220)
- Test: `tests/Sanctions.test.ts`

**Interfaces — Produces:** `PoliticsView { reputation; sanctionTicks; vote: { ticks; yes: number[]; no: number[] } | null }`, `PlayerView.politics`, `PlayerLike.isSanctioned()`.

Отдельное поле на `PlayerView`, а не в `PlayerState`: иначе пришлось бы менять бинарный кодек повторов.

- [ ] **Step 1: Падающий тест**

```ts
describe("Politics in player updates", () => {
  test("carries the vote and reputation", () => {
    game.executeNextTick();
    reportNuclearStrike(game, aggressor, victim);
    const update = (aggressor as any).toUpdate();
    expect(update.politics.reputation).toBe(90);
    expect(update.politics.vote.yes).toEqual([victim.smallID()]);
  });
});
```

- [ ] **Step 2:** запуск → FAIL (`politics` undefined).

- [ ] **Step 3: Типы** — `GameUpdates.ts`:

```ts
export interface PoliticsView {
  reputation: number;
  sanctionTicks: number;
  vote: { ticks: number; yes: number[]; no: number[] } | null;
}
```

и в `PlayerUpdate`: `politics?: PoliticsView;`. В `ReadViews.ts`, `PlayerLike`: `isSanctioned(): boolean;`.

- [ ] **Step 4: Движок** — `PlayerImpl.toFullUpdate()`, в объект обновления: `politics: this.politicsView(),`; метод:

```ts
  private politicsView(): PoliticsView {
    const now = this.mg.ticks();
    const vote = this.politics.vote;
    return {
      reputation: this.reputation(),
      sanctionTicks: Math.max(0, this.politics.sanctionedUntil - now),
      vote:
        vote === null
          ? null
          : {
              ticks: Math.max(0, vote.endsAt - now),
              yes: [...vote.yes],
              no: [...vote.no],
            },
    };
  }
```

`GameUpdateUtils.ts`: функция сравнения, условие в большой проверке равенства (`politicsEqual(prev.politics, next.politics) &&`) и строка `setIfDifferent("politics", politicsEqual(prev.politics, next.politics));`:

```ts
function politicsEqual(a?: PoliticsView, b?: PoliticsView): boolean {
  if (a === undefined || b === undefined) return a === b;
  return (
    a.reputation === b.reputation &&
    a.sanctionTicks === b.sanctionTicks &&
    a.vote?.ticks === b.vote?.ticks &&
    a.vote?.yes.length === b.vote?.yes.length &&
    a.vote?.no.length === b.vote?.no.length
  );
}
```

- [ ] **Step 5: Клиент** — `PlayerView.ts`:

```ts
  public politics: PoliticsView = {
    reputation: 100,
    sanctionTicks: 0,
    vote: null,
  };
```

в конце конструктора и в `applyUpdate` (параметр конструктора называется `data`, в `applyUpdate` — `pu`):

```ts
    if (data.politics !== undefined) this.politics = data.politics;
```

```ts
    if (pu.politics !== undefined) this.politics = pu.politics;
```

и метод:

```ts
  isSanctioned(): boolean {
    return this.politics.sanctionTicks > 0;
  }
```

- [ ] **Step 6:** `npm run typecheck`. Для каждого другого места, где объект объявлен как `PlayerLike` и не проходит проверку (вероятно `ReplayGameAdapter.ts` и `tests/util/viewStubs.ts`), добавить `isSanctioned() { return false; }`. → typecheck PASS, `npx vitest tests/Sanctions.test.ts PlayerUpdateDiff --run` → PASS.

- [ ] **Step 7: Commit** `git add packages src tests && git commit -m "feat: send politics state to the client"`

---

### Task 4: Последствия санкций

**Files:**
- Modify: `PlayerImpl.ts` (`canTrade` ~1262, `canBuildUnitType` ~1492)
- Modify: `packages/engine/src/configuration/EngineConfig.ts` (`unitCost`, ~345)
- Modify: `packages/engine-lib/src/configuration/Config.ts` (`troopIncreaseRate`, ~385)
- Test: `tests/Sanctions.test.ts`

- [ ] **Step 1: Падающие тесты**

```ts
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
    const cost = () =>
      game.unitInfo(UnitType.AtomBomb).cost(game, aggressor);
    aggressor.addGold(10_000_000n);
    aggressor.buildUnit(UnitType.MissileSilo, game.ref(0, 0), {});
    expect(aggressor.canBuild(UnitType.AtomBomb, game.ref(0, 10))).not.toBe(false);
    sanction();
    expect(aggressor.canBuild(UnitType.AtomBomb, game.ref(0, 10))).toBe(false);
    ticks(1800);
    expect(aggressor.canBuild(UnitType.AtomBomb, game.ref(0, 10))).not.toBe(false);
    expect(cost()).toBe(1_500_000n);
    ticks(1800);
    expect(cost()).toBe(750_000n);
  });

  test("troops grow slower", () => {
    const before = game.config().troopIncreaseRate(aggressor);
    sanction();
    expect(game.config().troopIncreaseRate(aggressor)).toBeCloseTo(before * 0.75, 0);
  });
});
```

- [ ] **Step 2:** запуск → FAIL.

- [ ] **Step 3: Торговля** — `canTrade`:

```ts
    return (
      !embargo &&
      !this.isSanctionedBy(other) &&
      !other.isSanctionedBy(this) &&
      other.id() !== this.id()
    );
```

- [ ] **Step 4: Запрет** — в `canBuildUnitType` после проверки `isUnitDisabled`:

```ts
    if (
      (unitType === UnitType.AtomBomb ||
        unitType === UnitType.HydrogenBomb ||
        unitType === UnitType.MIRV) &&
      this.isSanctioned()
    ) {
      return false;
    }
```

- [ ] **Step 5: Цена** — `EngineConfig.ts`:

```ts
  private nukeCost(base: EngineUnitInfo["cost"]): EngineUnitInfo["cost"] {
    return (game: Game, player: Player, extraUnits?: number) =>
      base(game, player, extraUnits) * BigInt(player.nukeCostMultiplier());
  }
```

Обернуть ею результат веток `AtomBomb`, `HydrogenBomb` и `MIRV`, например:

```ts
      case UnitType.AtomBomb:
        return this.nukeCost(
          this.costWrapper(() => 750_000, UnitType.AtomBomb),
        );
```

- [ ] **Step 6: Рост войск** — `Config.troopIncreaseRate`, прямо перед `return`:

```ts
    if (player.isSanctioned()) {
      toAdd *= this.sanctionTroopGrowthMultiplier();
    }
```

- [ ] **Step 7:** `npx vitest tests/Sanctions.test.ts --run` → PASS.

- [ ] **Step 8: Commit** `git add packages tests && git commit -m "feat: sanctions block trade and nukes, slow troop growth"`

---

### Task 5: Голос игрока (intent)

**Files:**
- Modify: `packages/engine-api/src/Schemas.ts` (тип ~34, схема ~490, union ~739–765)
- Create: `packages/engine/src/execution/SanctionVoteExecution.ts`
- Modify: `ExecutionManager.ts`, `packages/engine/src/snapshot/ExecutionRegistry.ts`
- Test: `tests/Sanctions.test.ts`, `tests/zbin/wire.test.ts` (~80)

**Interfaces — Produces:** intent `{ type: "sanction_vote", target: PlayerID, support: boolean }`, `new SanctionVoteExecution(voter, targetID, support)`.

- [ ] **Step 1: Падающий тест**

```ts
import { SanctionVoteExecution } from "@openfront/engine/execution/SanctionVoteExecution";

describe("SanctionVoteExecution", () => {
  test("records the vote", () => {
    reportNuclearStrike(game, aggressor, victim);
    game.addExecution(
      new SanctionVoteExecution(third, aggressor.id(), false),
    );
    ticks(2);
    expect(aggressor.politics.vote?.no).toEqual([third.smallID()]);
  });
});
```

- [ ] **Step 2:** запуск → FAIL (модуль не найден).

- [ ] **Step 3: Execution** — `SanctionVoteExecution.ts`

```ts
import { PlayerID } from "@openfront/engine-api/game/GameTypes";
import { zPlayerRef } from "@openfront/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Player } from "../game/Game";
import { castSanctionVote } from "../game/Politics";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";

export class SanctionVoteExecution implements Execution {
  private active = true;

  constructor(
    private voter: Player,
    private targetID: PlayerID,
    private support: boolean,
  ) {}

  init(mg: Game, _: number): void {
    if (mg.hasPlayer(this.targetID)) {
      castSanctionVote(mg, this.voter, mg.player(this.targetID), this.support);
    }
    this.active = false;
  }

  tick(_: number): void {}

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return SanctionVoteExecutionSnapshot.write({
      active: this.active,
      voter: w.player(this.voter),
      targetID: this.targetID,
      support: this.support,
    });
  }

  restoreSnapshot(s: SanctionVoteState, r: SnapshotReader): void {
    this.active = s.active;
    this.voter = r.player(s.voter);
    this.targetID = s.targetID;
    this.support = s.support;
  }
}

const SanctionVoteStateSchema = z.object({
  active: z.boolean(),
  voter: zPlayerRef(),
  targetID: z.string(),
  support: z.boolean(),
});
type SanctionVoteState = z.infer<typeof SanctionVoteStateSchema>;

export const SanctionVoteExecutionSnapshot = execSnapshotType({
  name: "SanctionVote",
  version: 1,
  schema: SanctionVoteStateSchema,
  cls: () => SanctionVoteExecution,
});
```

- [ ] **Step 4: Регистрация**

`Schemas.ts` — в тип `Intent` добавить `| SanctionVoteIntent`; рядом с остальными:

```ts
export type SanctionVoteIntent = z.infer<typeof SanctionVoteIntentSchema>;
```

```ts
export const SanctionVoteIntentSchema = z.object({
  type: z.literal("sanction_vote"),
  target: MappedID,
  support: z.boolean(),
});
```

`SanctionVoteIntentSchema,` — последним элементом union после `SetLobbyMapIntentSchema`.

`ExecutionManager.ts`:

```ts
      case "sanction_vote":
        return new SanctionVoteExecution(player, intent.target, intent.support);
```

`ExecutionRegistry.ts`: импорт и `SanctionVoteExecutionSnapshot,` в список перед `ShellExecutionSnapshot`.

`tests/zbin/wire.test.ts`, рядом с `breakAlliance`:

```ts
  { type: "sanction_vote", clientID: P1, target: P3, support: true },
```

- [ ] **Step 5:** `npx vitest tests/Sanctions.test.ts wire snapshot --run` → PASS; `npm run typecheck` → PASS.

- [ ] **Step 6: Commit** `git add packages tests && git commit -m "feat: add sanction vote intent"`

---

### Task 6: Боты

**Files:**
- Create: `packages/engine/src/execution/nation/NationSanctionBehavior.ts`
- Modify: `NationExecution.ts` (~262), `nation/NationAllianceBehavior.ts` (`getAllianceDecision`, после проверки предателей)
- Test: `tests/Sanctions.test.ts`

**Interfaces — Produces:** `voteOnSanctions(game, player)`.

- [ ] **Step 1: Падающие тесты**

```ts
import { AllianceRequestExecution } from "@openfront/engine/execution/alliance/AllianceRequestExecution";
import { voteOnSanctions } from "@openfront/engine/execution/nation/NationSanctionBehavior";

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
```

- [ ] **Step 2:** запуск → FAIL.

- [ ] **Step 3: Поведение** — `NationSanctionBehavior.ts`

```ts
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
```

- [ ] **Step 4: Подключение** — `NationExecution.tick`, сразу после блока `if (this.mg.config().gameConfig().tutorial) {...}`:

```ts
    if (ticks % 10 === 0) voteOnSanctions(this.mg, this.player);
```

`NationAllianceBehavior.getAllianceDecision`, сразу после блока «Nearly always reject traitors»:

```ts
    // Distrust states with a bad record even after the traitor mark is gone
    if (
      otherPlayer.reputation() <
        this.game.config().reputationDistrustThreshold() &&
      this.random.nextInt(0, 100) < 80
    ) {
      return false;
    }
```

- [ ] **Step 5:** `npx vitest tests/Sanctions.test.ts Nation --run` → PASS. Если упадут старые тесты `NationAllianceBehavior` с заглушками игроков без `reputation`, добавить в заглушку `reputation: () => 100`.

- [ ] **Step 6: Commit** `git add packages tests && git commit -m "feat: nations vote on sanctions and distrust bad reputation"`

---

### Task 7: Интерфейс

**Files:**
- Create: `src/client/hud/layers/SanctionsPanel.ts`
- Modify: `src/client/Transport.ts` (~188, ~362, ~1045), `src/client/hud/GameRenderer.ts` (~266, массивы `layers` и `singletonLayers`), `index.html` (~759), `src/client/hud/layers/PlayerPanel.ts` (~892)
- Modify: `resources/lang/en.json`
- Test: `tests/EnJsonSorted.test.ts` (существующий)

- [ ] **Step 1: Событие** — `Transport.ts`, по образцу `SendEmbargoIntentEvent`:

```ts
export class SendSanctionVoteIntentEvent implements GameEvent {
  constructor(
    public readonly target: PlayerView,
    public readonly support: boolean,
  ) {}
}
```

подписка:

```ts
    this.subscribe(SendSanctionVoteIntentEvent, (e) =>
      this.sendIntent({
        type: "sanction_vote",
        target: e.target.id(),
        support: e.support,
      }),
    );
```

- [ ] **Step 2: Панель** — `SanctionsPanel.ts`

```ts
import { LitElement, html, nothing } from "lit";
import { customElement } from "lit/decorators.js";
import { EventBus } from "@openfront/shared/EventBus";
import { Controller } from "../../Controller";
import { SendSanctionVoteIntentEvent } from "../../Transport";
import { translateText } from "../../Utils";
import { GameView, PlayerView } from "../../view";

@customElement("sanctions-panel")
export class SanctionsPanel extends LitElement implements Controller {
  public game: GameView;
  public eventBus: EventBus;

  createRenderRoot() {
    return this;
  }

  tick() {
    this.requestUpdate();
  }

  private weight(ids: number[]): number {
    return ids.reduce((sum, id) => {
      const p = this.game.playerBySmallID(id);
      return p.isPlayer() ? sum + (p as PlayerView).numTilesOwned() : sum;
    }, 0);
  }

  private vote(target: PlayerView, support: boolean) {
    this.eventBus.emit(new SendSanctionVoteIntentEvent(target, support));
  }

  private renderVote(target: PlayerView, me: PlayerView) {
    const vote = target.politics.vote!;
    const yes = this.weight(vote.yes);
    const no = this.weight(vote.no);
    const total = Math.max(1, yes + no);
    const name = target.displayName();
    const voted =
      vote.yes.includes(me.smallID()) || vote.no.includes(me.smallID());
    return html`<div class="rounded-lg bg-gray-900/90 p-2 text-white">
      <div>
        ${target === me
          ? translateText("sanctions.own_vote")
          : translateText("sanctions.prompt", { name })}
      </div>
      <div class="text-xs text-gray-300">
        ${translateText("sanctions.tally", {
          yes: Math.round((yes * 100) / total),
          no: Math.round((no * 100) / total),
          seconds: Math.ceil(vote.ticks / 10),
        })}
      </div>
      ${target === me
        ? nothing
        : voted
          ? html`<div class="text-xs">${translateText("sanctions.voted")}</div>`
          : html`<div class="mt-1 flex justify-center gap-2">
              <button
                class="rounded bg-red-600 px-3 py-1"
                @click=${() => this.vote(target, true)}
              >
                ${translateText("sanctions.yes")}
              </button>
              <button
                class="rounded bg-gray-600 px-3 py-1"
                @click=${() => this.vote(target, false)}
              >
                ${translateText("sanctions.no")}
              </button>
            </div>`}
    </div>`;
  }

  render() {
    const me = this.game?.myPlayer();
    if (!me || !me.isAlive()) return nothing;
    const players = this.game.playerViews().filter((p) => p.isAlive());
    const votes = players.filter((p) => p.politics.vote !== null);
    const sanctioned = players.filter((p) => p.isSanctioned());
    if (votes.length === 0 && sanctioned.length === 0) return nothing;
    return html`<div
      class="pointer-events-auto fixed left-1/2 top-20 z-[1000] flex -translate-x-1/2 flex-col gap-2 text-center text-sm"
    >
      ${votes.map((p) => this.renderVote(p, me))}
      ${sanctioned.map((p) => {
        const seconds = Math.ceil(p.politics.sanctionTicks / 10);
        return html`<div class="rounded bg-red-900/80 px-2 py-1 text-white">
          ${p === me
            ? translateText("sanctions.you_sanctioned", { seconds })
            : translateText("sanctions.sanctioned", {
                name: p.displayName(),
                seconds,
              })}
        </div>`;
      })}
    </div>`;
  }
}
```

- [ ] **Step 3: Подключение**

`index.html` после `<heads-up-message></heads-up-message>`:

```html
    <sanctions-panel></sanctions-panel>
```

`GameRenderer.ts`:

```ts
  const sanctionsPanel = document.querySelector(
    "sanctions-panel",
  ) as SanctionsPanel;
  if (!(sanctionsPanel instanceof SanctionsPanel)) {
    console.error("sanctions panel not found");
  }
  sanctionsPanel.game = game;
  sanctionsPanel.eventBus = eventBus;
```

плюс `import { SanctionsPanel } from "./layers/SanctionsPanel";` и `sanctionsPanel,` в обоих массивах после `headsUpMessage,`.

`PlayerPanel.ts`, в `renderIdentityRow` после `${this.renderTraitorBadge(other)}`:

```ts
      <div class="text-xs text-gray-300">
        ${translateText("player_panel.reputation", {
          value: other.politics?.reputation ?? 100,
        })}
      </div>
```

- [ ] **Step 4: Тексты.** `en.json`: ключ `"sanctions"` верхнего уровня перед `"saved_games"`, а `"reputation"` — в `player_panel` по алфавиту.

```json
  "sanctions": {
    "no": "No",
    "own_vote": "Others are voting on sanctions against you",
    "prompt": "{name} used a nuclear weapon. Impose sanctions?",
    "sanctioned": "{name} is under sanctions: {seconds}s",
    "started": "Vote on sanctions against {name}",
    "status_failed": "Sanctions against {name} rejected",
    "status_passed": "Sanctions imposed on {name}",
    "tally": "For {yes}% · Against {no}% · {seconds}s",
    "voted": "Vote cast",
    "yes": "Yes",
    "you_sanctioned": "You are under sanctions: no trade with supporters, no nuclear weapons, slower troop growth ({seconds}s)"
  },
```

`"reputation": "Reputation: {value}/100"`.

- [ ] **Step 5:** `npm run typecheck && npm run lint && npx vitest EnJsonSorted LayerBoundaries PlayerPanel --run` → PASS.

- [ ] **Step 6: Commit** `git add src resources/lang/en.json index.html && git commit -m "feat: sanctions vote panel and reputation in player panel"`

---

### Task 8: Проверка

- [ ] **Step 1:** `npm test` → всё проходит. Если что-то падает, сравнить с `main` (`git stash; git switch main; npm test`), чтобы отделить старые падения от новых.
- [ ] **Step 2:** `npm run dev`, открыть http://localhost:9000, одиночная партия с государствами и включённым «infinite gold».
- [ ] **Step 3:** Построить шахту, ударить атомной бомбой по боту. Ожидается: панель голосования у верхнего края, через 20 секунд сообщение об итоге; при принятии санкций кнопки бомб недоступны.
- [ ] **Step 4:** Открыть панель другого государства — видна репутация.
- [ ] **Step 5:** Сыграть партию целиком и записать: не слишком ли часто и долго действуют санкции, как голосуют боты.
