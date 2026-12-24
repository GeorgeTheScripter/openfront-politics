import { EventBus } from "@openfront/shared/EventBus";
import { LitElement, html, nothing } from "lit";
import { customElement } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import "../../components/OfIcon";
import { Controller } from "../../Controller";
import { GoToPlayerEvent } from "../../TransformHandler";
import { SendSanctionVoteIntentEvent } from "../../Transport";
import { renderDuration, translateText } from "../../Utils";
import { GameView, PlayerView } from "../../view";
import { ticksToSeconds } from "../GameTicks";
import { keepPressKeysFromGame, pressWithoutFocus } from "../HudKeys";
import { timeLeftLine } from "../TimeLeftLine";
import { TINT } from "../Tint";
import {
  ACTIONS,
  BUTTON,
  CARD,
  HEAD,
  ICON_SIZE,
  LIST,
  MARK,
  NO,
  QUIET,
  SECONDS,
  TITLE,
  YES,
} from "./ActionableEvents";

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

  private goTo(target: PlayerView) {
    this.eventBus.emit(new GoToPlayerEvent(target));
  }

  private renderTitle(target: PlayerView, text: string) {
    return html`<button
      class=${TITLE}
      @mousedown=${pressWithoutFocus}
      @click=${() => this.goTo(target)}
    >
      ${text}
    </button>`;
  }

  private renderSeconds(ticks: number) {
    return html`<span aria-hidden="true" class=${SECONDS}
      >${renderDuration(Math.ceil(ticksToSeconds(ticks)))}</span
    >`;
  }

  private renderButton(
    look: string,
    icon: "focus" | "check" | "close",
    text: string,
    action: () => void,
  ) {
    return html`<button
      class="${BUTTON} ${look}"
      @mousedown=${pressWithoutFocus}
      @click=${action}
    >
      <of-icon name=${icon} size=${ICON_SIZE}></of-icon>
      ${text}
    </button>`;
  }

  private renderVote(target: PlayerView, me: PlayerView) {
    const vote = target.politics.vote!;
    const yes = this.weight(vote.yes);
    const no = this.weight(vote.no);
    const total = Math.max(1, yes + no);
    const voted =
      vote.yes.includes(me.smallID()) || vote.no.includes(me.smallID());
    const title =
      target === me
        ? translateText("sanctions.own_vote")
        : translateText("sanctions.prompt", { name: target.displayName() });
    return html`<div role="group" aria-label=${title} class=${CARD}>
      <div class=${HEAD}>
        <span class="${MARK} text-yellow-400">
          <of-icon name="atom-bomb" size=${ICON_SIZE}></of-icon>
        </span>
        ${this.renderTitle(target, title)} ${this.renderSeconds(vote.ticks)}
        <div class="col-start-2 col-span-2 text-xs text-white/70">
          ${translateText("sanctions.tally", {
            yes: Math.round((yes * 100) / total),
            no: Math.round((no * 100) / total),
          })}
          ${voted ? html`· ${translateText("sanctions.voted")}` : nothing}
        </div>
      </div>
      ${
        target === me || voted
          ? nothing
          : html`<div class="${ACTIONS} gap-1">
              ${this.renderButton(
                `flex-none @max-[15rem]:basis-full ${QUIET}`,
                "focus",
                translateText("events_display.focus"),
                () => this.goTo(target),
              )}
              ${this.renderButton(
                YES,
                "check",
                translateText("sanctions.yes"),
                () => this.vote(target, true),
              )}
              ${this.renderButton(
                NO,
                "close",
                translateText("sanctions.no"),
                () => this.vote(target, false),
              )}
            </div>`
      }
      ${timeLeftLine(vote.ticks / this.game.config().sanctionVoteDuration())}
    </div>`;
  }

  private renderSanctioned(target: PlayerView, me: PlayerView) {
    const own = target === me;
    return html`<div class="${HEAD} py-0.5">
      <span class="${MARK} ${own ? "text-red-400" : "text-yellow-400"}">
        <of-icon name="embargo" size=${ICON_SIZE}></of-icon>
      </span>
      ${this.renderTitle(
        target,
        own
          ? translateText("sanctions.you_sanctioned")
          : translateText("sanctions.sanctioned", {
              name: target.displayName(),
            }),
      )}
      ${this.renderSeconds(target.politics.sanctionTicks)}
    </div>`;
  }

  render() {
    const me = this.game?.myPlayer();
    if (!me || !me.isAlive()) return nothing;
    const players = this.game.playerViews().filter((p) => p.isAlive());
    const votes = players.filter((p) => p.politics.vote !== null);
    // Your own sanctions first, so the list's scroll never hides them.
    const sanctioned = players
      .filter((p) => p.isSanctioned())
      .sort((a, b) => Number(b === me) - Number(a === me));
    if (votes.length === 0 && sanctioned.length === 0) return nothing;
    return html`<div
      class=${LIST}
      @keydown=${keepPressKeysFromGame}
      @keyup=${keepPressKeysFromGame}
    >
      ${
        sanctioned.length === 0
          ? nothing
          : html`<div class=${CARD}>
              ${
                me.isSanctioned()
                  ? html`<span class="${TINT} text-red-400"></span>`
                  : nothing
              }
              <div class="max-h-32 overflow-y-auto">
                ${sanctioned.map((p) => this.renderSanctioned(p, me))}
              </div>
            </div>`
      }
      ${repeat(
        votes,
        (p) => p.smallID(),
        (p) => this.renderVote(p, me),
      )}
    </div>`;
  }
}
