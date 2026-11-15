/**
 * Contribution host (phantomdeck-cli X1, X4; R31.2, R31.4).
 * Hands a `KEY` effect of a contributed drawer to its `onPress` handler and
 * gives the handler a `DrawerNav` bound to the view the press came from.
 */
import type { FlowResult } from "../flows/action-runner";
import type { DrawerRegistry } from "../layout/drawer-registry";
import type { DrawerId } from "../layout/types";
import type { Logger } from "../logger";
import { createSilentLogger } from "../logger";
import type { Effect } from "../router/types";

export type KeyEffect = Extract<NonNullable<Effect>, { type: "KEY" }>;

/** Navigation a contributed key handler may request (X4). Sub-page navigation (X6) is added later. */
export interface DrawerNav {
  /** Close the drawer and show the parent screen. Ignored once the view the press came from has ended. */
  close(): void;
}

/** Key surface handed to `onShow`. Implemented with the renderer order (X2, X7). */
export interface KeySurface {
  /** False once this view ended. */
  isLive(): boolean;
  /** Dropped when the view is not live or the key is not on the shown page. */
  setImage(keyId: string, image: string): void;
  play(keyId: string, anim: { intervalMs: number; frame(tick: number): string }): void;
  /** Stop one key or all keys; a key keeps its last image. */
  stop(keyId?: string): void;
}

/** The part of the store the host reads and drives. `DeckStore` implements it. */
export interface ContributionHostStore {
  getSnapshot(): { readonly epoch: number };
  closeDrawer(drawer: DrawerId): void;
}

export interface ContributionHostOptions {
  registry: DrawerRegistry;
  store: ContributionHostStore;
  logger?: Logger;
}

const IGNORED: FlowResult = { feedback: "ignored" };
const ALERT: FlowResult = { feedback: "alert" };

export class ContributionHost {
  private readonly logger: Logger;

  constructor(private readonly opts: ContributionHostOptions) {
    this.logger = opts.logger ?? createSilentLogger();
  }

  /**
   * Run the contributed handler for `effect`. Never rejects: a throwing or
   * rejecting handler gives `alert` with one warning.
   */
  async press(effect: KeyEffect): Promise<FlowResult> {
    const contribution = this.opts.registry.contribution(effect.drawer);
    if (contribution === undefined) {
      this.logger.warn(`No contribution for drawer "${effect.drawer}"; key "${effect.keyId}" ignored`);
      return IGNORED;
    }
    const nav = this.navFor(effect.drawer);
    try {
      return await contribution.onPress(effect.keyId, nav);
    } catch (err) {
      this.logger.warn(`Contributed key "${effect.keyId}" of drawer "${effect.drawer}" failed`);
      this.logger.debug("Contributed key failure detail", err);
      return ALERT;
    }
  }

  /** A nav bound to the open token (store epoch) of the current view. */
  private navFor(drawer: DrawerId): DrawerNav {
    const { store } = this.opts;
    const token = store.getSnapshot().epoch;
    const live = (): boolean => store.getSnapshot().epoch === token;
    return {
      close: () => {
        if (!live()) {
          this.logger.debug(`Stale close for drawer "${drawer}" ignored`);
          return;
        }
        store.closeDrawer(drawer);
      },
    };
  }
}
