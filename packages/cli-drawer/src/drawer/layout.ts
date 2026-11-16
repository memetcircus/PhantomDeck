import { back, custom, type KeyDef, type Page } from "@phantomdeck/core";

/** Drawer id of the Kiro_CLI_Drawer. */
export const CLI_DRAWER = "kiro-cli" as const;

/** Key ids of the Kiro_CLI_Drawer (design "Drawer pages"). */
export const CLI_KEY = {
  back: "kiro-cli.back",
  newSession: "cli.new-session",
  voice: "cli.voice",
  model: "cli.model",
  compact: "cli.compact",
  tangent: "cli.tangent",
} as const;

/** Number of Session_Slots (R8.2). */
export const SESSION_SLOT_COUNT = 9;

/** Key id of Session_Slot `n` (1 to 9). */
export const slotKeyId = (n: number): string => `cli.slot-${n}`;

/** Every Session_Slot key id, in slot order session 1 to session 9. */
export const SLOT_KEY_IDS: readonly string[] = Array.from({ length: SESSION_SLOT_COUNT }, (_, i) => slotKeyId(i + 1));

const PHASE = { phase: 2 } as const;

const slot = (n: number): KeyDef => custom(slotKeyId(n), `Session ${n}`, PHASE);

/**
 * The Kiro_CLI_Drawer page (R8.1). Index is `row * 5 + column`:
 *
 * | Row \ Col | 0       | 1           | 2         | 3         | 4         |
 * | 0         | BACK    | New Session | session 1 | session 2 | session 3 |
 * | 1         | Voice   | Model       | session 4 | session 5 | session 6 |
 * | 2         | Compact | Tangent     | session 7 | session 8 | session 9 |
 *
 * New Session, Voice, Model, Compact and Tangent use art (R8.4; the Model,
 * Compact and Tangent art was added after R8.5 by owner approval). Every key ships in phase 2.
 */
export const CLI_DRAWER_PAGE: Page = [
  { ...back(CLI_DRAWER), availableFrom: 2 },
  custom(CLI_KEY.newSession, "New Session", { art: "new_session", ...PHASE }),
  slot(1),
  slot(2),
  slot(3),
  custom(CLI_KEY.voice, "Voice", { art: "voice", ...PHASE }),
  custom(CLI_KEY.model, "Model", { art: "model", ...PHASE }),
  slot(4),
  slot(5),
  slot(6),
  custom(CLI_KEY.compact, "Compact", { art: "compact", ...PHASE }),
  custom(CLI_KEY.tangent, "Tangent", { art: "tanjent", ...PHASE }),
  slot(7),
  slot(8),
  slot(9),
];
