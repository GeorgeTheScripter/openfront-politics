import { EventBus } from "@openfront/shared/EventBus";
import { LitElement, html, nothing } from "lit";
import { customElement } from "lit/decorators.js";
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
      return p.isPlayer() ? sum + p.numTilesOwned() : sum;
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
    const voted =
      vote.yes.includes(me.smallID()) || vote.no.includes(me.smallID());
    return html`<div
      class="hud-panel mt-1 rounded-lg p-2 text-center text-white"
    >
      <div>
        ${
          target === me
            ? translateText("sanctions.own_vote")
            : translateText("sanctions.prompt", { name: target.displayName() })
        }
      </div>
      <div class="text-xs text-gray-300">
        ${translateText("sanctions.tally", {
          yes: Math.round((yes * 100) / total),
          no: Math.round((no * 100) / total),
          seconds: Math.ceil(vote.ticks / 10),
        })}
      </div>
      ${
        target === me
          ? nothing
          : voted
            ? html`<div class="text-xs">
                ${translateText("sanctions.voted")}
              </div>`
            : html`<div class="mt-1 flex justify-center gap-2">
                <button
                  class="cursor-pointer rounded bg-red-600 px-3 py-1"
                  @click=${() => this.vote(target, true)}
                >
                  ${translateText("sanctions.yes")}
                </button>
                <button
                  class="cursor-pointer rounded bg-gray-600 px-3 py-1"
                  @click=${() => this.vote(target, false)}
                >
                  ${translateText("sanctions.no")}
                </button>
              </div>`
      }
    </div>`;
  }

  private renderSanctioned(target: PlayerView, me: PlayerView) {
    const seconds = Math.ceil(target.politics.sanctionTicks / 10);
    return html`<div class=${target === me ? "text-red-400" : "text-red-200"}>
      ${
        target === me
          ? translateText("sanctions.you_sanctioned", { seconds })
          : translateText("sanctions.sanctioned", {
              name: target.displayName(),
              seconds,
            })
      }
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
      class="flex w-full min-[1200px]:w-96 max-w-full flex-col text-sm"
    >
      ${
        sanctioned.length === 0
          ? nothing
          : html`<div
              class="hud-panel mt-1 max-h-32 overflow-y-auto rounded-lg px-2 py-1 text-white"
            >
              ${sanctioned.map((p) => this.renderSanctioned(p, me))}
            </div>`
      }
      ${votes.map((p) => this.renderVote(p, me))}
    </div>`;
  }
}
