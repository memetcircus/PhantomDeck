import { DRAWER_IDS } from "./types";
import type { DrawerId, Layout, Page } from "./types";
import { validateLayout } from "./validate";
import type { LayoutProblem, ValidateOptions } from "./validate";
import type { DrawerNav, KeySurface, OpenerSurface } from "../contrib/host";
import type { FlowResult } from "../flows/action-runner";
import type { SubPageId } from "../router/types";

/** Small read-only view of the deck state that an auto-close predicate may inspect. */
export interface AutoCloseSnapshot {
  /** True while Kiro is working. */
  readonly workActive: boolean;
  /** The drawer that is currently open, or null on the home page. */
  readonly openDrawer: DrawerId | null;
}

/** Returns true when the drawer must close. */
export type AutoClosePredicate = (snapshot: AutoCloseSnapshot) => boolean;

/**
 * A drawer page whose keys are handled by the contributing package
 * (phantomdeck-cli X1, X2). `custom` keys of `page` reach `onPress`.
 */
export interface DrawerContribution {
  readonly drawer: DrawerId;
  readonly page: Page;
  /** Second-level pages of the drawer, by sub-page id (X6). Each one follows the drawer page rules. */
  readonly subPages?: Readonly<Record<SubPageId, Page>>;
  onPress(keyId: string, nav: DrawerNav): Promise<FlowResult> | FlowResult;
  /** Called after the drawer's view is drawn; `view.sub` names the shown sub-page or is null (X6). */
  onShow?(view: { sub: SubPageId | null }, surface: KeySurface): void;
  /** Called when the drawer's view ends. */
  onHide?(): void;
  /** Current static image of a custom key, read whenever the core draws the key. */
  imageFor?(keyId: string): string | undefined;
  /**
   * Called after a view is drawn in which the drawer's home opener is a visible
   * key cell: home, and the working screen while the drawer alerts (X3, X5).
   */
  onOpenerShow?(surface: OpenerSurface): void;
  /** Called when that view ends. */
  onOpenerHide?(): void;
  /**
   * Asked when a press would open this drawer. `"handled"` keeps the drawer closed
   * (the contribution did something else with the press); `"default"` opens it.
   */
  onOpenerPress?(): "handled" | "default";
  /**
   * Hold threshold in ms for a custom key, read at key-down (X10, R31.10).
   * Undefined, or anything that is not a positive integer up to 10 000, keeps key-down `onPress`.
   */
  holdMsFor?(keyId: string): number | undefined;
  /** The key stayed down for the threshold. Called at most once per key-down. */
  onHold?(keyId: string, nav: DrawerNav): Promise<FlowResult> | FlowResult;
  /** Key-up of a deferred key. `held` is true when `onHold` already ran for this key-down. */
  onRelease?(keyId: string, nav: DrawerNav, info: HoldReleaseInfo): Promise<FlowResult> | FlowResult;
}

/** What `onRelease` learns about the key-down it ends (X10). */
export interface HoldReleaseInfo {
  /** Time from key-down to key-up. */
  readonly heldMs: number;
  /** True when `onHold` ran for this key-down. */
  readonly held: boolean;
}

export class DrawerContributionError extends Error {
  constructor(
    readonly drawer: string,
    readonly problems: readonly LayoutProblem[],
  ) {
    super(
      `Invalid contribution for drawer "${drawer}":\n` +
        problems.map((p) => `- [${p.rule}] ${p.id}: ${p.message}`).join("\n"),
    );
    this.name = "DrawerContributionError";
  }
}

const isDrawerId = (id: string): id is DrawerId => (DRAWER_IDS as readonly string[]).includes(id);

/**
 * Lets another package replace a drawer page and register auto-close
 * predicates (R4.9, R4.10, R27.4). All changes happen before the store starts;
 * `freeze()` returns the final immutable layout and closes the registry.
 */
export class DrawerRegistry {
  private drawers: Record<DrawerId, Page>;
  private readonly autoClose = new Map<DrawerId, AutoClosePredicate>();
  private readonly contributed = new Set<DrawerId>();
  private readonly contributions = new Map<DrawerId, DrawerContribution>();
  private subPages: Partial<Record<DrawerId, Readonly<Record<SubPageId, Page>>>> = {};
  private frozen: Layout | null = null;

  constructor(
    private readonly base: Layout,
    private readonly options: ValidateOptions,
  ) {
    this.drawers = { ...base.drawers };
    this.subPages = { ...(base.subPages ?? {}) };
  }

  /** Replace the page of a drawer. Throws `DrawerContributionError` when the page breaks a layout rule. */
  contribute(id: DrawerId, page: Page): void {
    this.apply(id, page, undefined);
  }

  /**
   * Contribute a drawer with its own key handler (phantomdeck-cli X1, X6). The
   * page and every sub-page are validated like `contribute`; a later call for
   * the same drawer replaces both.
   */
  contributeDrawer(c: DrawerContribution): void {
    this.apply(c.drawer, c.page, c.subPages);
    this.contributions.set(c.drawer, c);
  }

  private apply(id: DrawerId, page: Page, subPages: Readonly<Record<SubPageId, Page>> | undefined): void {
    this.assertOpen();
    if (!isDrawerId(id)) {
      throw new DrawerContributionError(String(id), [
        { id: String(id), rule: "missing-target", message: `Unknown drawer "${String(id)}"` },
      ]);
    }
    const nextSubs: Partial<Record<DrawerId, Readonly<Record<SubPageId, Page>>>> = { ...this.subPages };
    delete nextSubs[id];
    if (subPages !== undefined && Object.keys(subPages).length > 0) nextSubs[id] = subPages;
    const candidate: Layout = {
      home: this.base.home,
      drawers: { ...this.drawers, [id]: page },
      subPages: nextSubs,
    };
    const ownIds = new Set<string>([`drawer:${id}`, ...page.map((k) => k.id)]);
    for (const [subId, subPage] of Object.entries(subPages ?? {})) {
      ownIds.add(`sub:${id}/${subId}`);
      for (const k of subPage) ownIds.add(k.id);
    }
    const contributedDrawers = new Set<DrawerId>([...this.contributed, id]);
    const problems = validateLayout(candidate, { ...this.options, contributedDrawers }).filter((p) => ownIds.has(p.id));
    if (problems.length > 0) throw new DrawerContributionError(id, problems);
    this.drawers[id] = page;
    this.subPages = nextSubs;
    this.contributed.add(id);
  }

  /** The contribution registered for `id`, if any. */
  contribution(id: DrawerId): DrawerContribution | undefined {
    return this.contributions.get(id);
  }

  /** Register the predicate that closes `id` when it returns true. One predicate per drawer; a later call replaces it. */
  setAutoClose(id: DrawerId, predicate: AutoClosePredicate): void {
    this.assertOpen();
    this.autoClose.set(id, predicate);
  }

  getAutoClose(id: DrawerId): AutoClosePredicate | undefined {
    return this.autoClose.get(id);
  }

  /** Apply everything, deep-freeze the result and refuse further changes. Repeated calls return the same object. */
  freeze(): Layout {
    if (this.frozen === null) {
      const drawers = {} as Record<DrawerId, Page>;
      const freezePage = (page: Page): Page => Object.freeze(page.map((k) => Object.freeze({ ...k })));
      for (const d of DRAWER_IDS) drawers[d] = freezePage(this.drawers[d]);
      const subPages: Partial<Record<DrawerId, Readonly<Record<SubPageId, Page>>>> = {};
      for (const d of DRAWER_IDS) {
        const subs = this.subPages[d];
        if (subs === undefined) continue;
        const frozenSubs: Record<SubPageId, Page> = {};
        for (const [subId, page] of Object.entries(subs)) frozenSubs[subId] = freezePage(page);
        subPages[d] = Object.freeze(frozenSubs);
      }
      this.frozen = Object.freeze({
        home: freezePage(this.base.home),
        drawers: Object.freeze(drawers),
        subPages: Object.freeze(subPages),
      });
    }
    return this.frozen;
  }

  private assertOpen(): void {
    if (this.frozen !== null) throw new Error("DrawerRegistry is frozen; contributions must happen before the store starts");
  }
}
