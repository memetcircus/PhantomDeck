export type Row = 0 | 1 | 2;
export type Col = 0 | 1 | 2 | 3 | 4;
export type Pos = { row: Row; col: Col };

export const PAGE_SIZE = 15;
export const COLUMNS = 5;

/** Tile index of a position: row * 5 + column. */
export const posIndex = (p: Pos): number => p.row * COLUMNS + p.col;

export const posOfIndex = (index: number): Pos => ({
  row: Math.floor(index / COLUMNS) as Row,
  col: (index % COLUMNS) as Col,
});

export const DRAWER_IDS = [
  "snippets",
  "ops",
  "rec",
  "git",
  "sessions",
  "specs",
  "stats",
  "kiro-cli",
  "crew",
] as const;
export type DrawerId = (typeof DRAWER_IDS)[number];

/**
 * Closed set of action ids. Each one needs a flow in the catalogue; the layout
 * validator rejects an action without a flow id.
 */
export const ACTION_IDS = [
  // home
  "screenshot",
  "voice",
  "struct",
  "go",
  "ask-kiro",
  "term-to-chat",
  "stop",
  // snippets
  "snippet.be-honest",
  "snippet.dont-code-yet",
  "snippet.show-options",
  "snippet.explain-why",
  "snippet.keep-short",
  "snippet.no-tests",
  // ops
  "ops.criticize",
  "ops.refactor",
  "ops.write-tests",
  "ops.explain",
  "ops.fix-bug",
  "ops.optimize",
  "ops.review",
  "ops.document",
  "ops.simplify",
  // rec
  "rec.screen",
  "rec.phone",
  // git
  "git.commit",
  "git.review-changes",
  "git.pr-description",
  "git.resolve-conflicts",
  "git.status",
  "git.diff",
  "git.log",
  // sessions (phase 2)
  "sessions.new",
  "sessions.previous-tab",
  "sessions.next-tab",
  "sessions.close",
  "sessions.find-in-chat",
  // specs
  "specs.start",
  "specs.understand-workspace",
  "specs.next-task",
  "specs.update",
  "specs.check-done",
  "specs.bugfix",
  "specs.generate",
  // stats (phase 2)
  "stats.context",
  "stats.media",
  "stats.credits",
  "stats.model",
] as const;
export type ActionId = (typeof ACTION_IDS)[number];

/**
 * `custom`: a key owned by a contributed drawer. A press yields a `KEY` effect
 * that the contribution handles; the validator allows it only in a contributed page.
 */
export type KeyKind = "action" | "opener" | "back" | "stat" | "empty" | "custom";

export interface KeyDef {
  /** Unique across the whole layout, for example `home.screenshot`. */
  id: string;
  /** Up to two lines on the placeholder tile. */
  label: string;
  kind: KeyKind;
  /** File name in assets/icons without extension. */
  art?: string;
  /** For kind `action` or `stat`. */
  action?: ActionId;
  /** For kind `opener`. */
  opens?: DrawerId;
  excludeFromAnimation?: boolean;
  /** Phase number in which the key becomes available. */
  availableFrom: 1 | 2;
  /**
   * The key's feature is not verified or not wired yet (R25.4). An inert key is
   * unavailable in every phase: it renders its dimmed placeholder and ignores presses.
   * The verification or wiring task removes the flag.
   */
  inert?: true;
}

/** `isAvailable(key)`: shipped in `phase` and not inert (R3.6, R25.4). */
export const isKeyAvailable = (key: KeyDef, phase: number): boolean =>
  key.availableFrom <= phase && key.inert !== true;

/** Always 15 entries; the index is `posIndex`. */
export type Page = readonly KeyDef[];

/** Pattern of a sub-page id (phantomdeck-cli X6). */
export const SUB_PAGE_ID_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;

export interface Layout {
  home: Page;
  drawers: Record<DrawerId, Page>;
  /**
   * Second-level pages of a contributed drawer, by drawer and sub-page id
   * (phantomdeck-cli X6). Empty in `LAYOUT`; absent means empty.
   */
  subPages?: Partial<Record<DrawerId, Readonly<Record<string, Page>>>>;
}

/** The sub-page `sub` of `drawer`, or undefined. Own properties only, so `constructor` is never a sub-page. */
export function subPageOf(layout: Layout, drawer: DrawerId, sub: string): Page | undefined {
  const pages = layout.subPages?.[drawer];
  if (pages === undefined || !Object.prototype.hasOwnProperty.call(pages, sub)) return undefined;
  return pages[sub];
}

export interface KeyOptions {
  art?: string;
  phase?: 1 | 2;
  excludeFromAnimation?: boolean;
  inert?: true;
}

const withOptions = (key: KeyDef, opts: KeyOptions): KeyDef => {
  const out: KeyDef = { ...key, availableFrom: opts.phase ?? 1 };
  if (opts.art !== undefined) out.art = opts.art;
  if (opts.excludeFromAnimation) out.excludeFromAnimation = true;
  if (opts.inert === true) out.inert = true;
  return out;
};

export const action = (
  id: string,
  label: string,
  actionId: ActionId,
  opts: KeyOptions = {},
): KeyDef => withOptions({ id, label, kind: "action", action: actionId, availableFrom: 1 }, opts);

export const stat = (
  id: string,
  label: string,
  actionId: ActionId,
  opts: KeyOptions = {},
): KeyDef => withOptions({ id, label, kind: "stat", action: actionId, availableFrom: 1 }, opts);

export const opener = (
  id: string,
  label: string,
  drawer: DrawerId,
  opts: KeyOptions = {},
): KeyDef => withOptions({ id, label, kind: "opener", opens: drawer, availableFrom: 1 }, opts);

/** BACK key of a drawer. Its id is `<drawer>.back`. */
export const back = (drawer: DrawerId): KeyDef => ({
  id: `${drawer}.back`,
  label: "Back",
  kind: "back",
  art: "back",
  availableFrom: 1,
});

/** Key of a contributed drawer, handled by the contribution (kind `custom`). */
export const custom = (id: string, label: string, opts: KeyOptions = {}): KeyDef =>
  withOptions({ id, label, kind: "custom", availableFrom: 1 }, opts);
/** Explicit empty slot, rendered as a plain dark tile. The id must still be unique. */
export const empty = (id: string): KeyDef => ({
  id,
  label: "",
  kind: "empty",
  availableFrom: 1,
});
