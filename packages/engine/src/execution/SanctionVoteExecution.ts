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
