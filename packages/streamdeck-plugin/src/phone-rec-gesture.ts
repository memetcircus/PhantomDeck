import type { FlowResult, Pos } from "@phantomdeck/core";
import { PHONE_SETUP_LONG_PRESS_MS } from "@phantomdeck/core";

export interface PhoneRecGestureTimer {
  setTimeout(callback: () => void, delayMs: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface PhoneRecGestureOptions {
  readonly capture: () => Promise<FlowResult>;
  readonly setup: () => Promise<FlowResult>;
  readonly onResult: (result: FlowResult, pos: Pos) => void;
  readonly timer?: PhoneRecGestureTimer;
  readonly holdMs?: number;
}

interface ActivePress {
  readonly pos: Pos;
  longPress: boolean;
  timer: unknown;
}

const defaultTimer: PhoneRecGestureTimer = {
  setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimeout: (handle) => clearTimeout(handle as NodeJS.Timeout),
};

/** Defers only the existing Phone Rec action so a hold can launch QR setup. */
export class PhoneRecGesture {
  private active?: ActivePress;
  private readonly timer: PhoneRecGestureTimer;
  private readonly holdMs: number;

  constructor(private readonly options: PhoneRecGestureOptions) {
    this.timer = options.timer ?? defaultTimer;
    this.holdMs = options.holdMs ?? PHONE_SETUP_LONG_PRESS_MS;
  }

  start(pos: Pos): void {
    this.cancelActive();
    const active: ActivePress = { pos, longPress: false, timer: undefined };
    active.timer = this.timer.setTimeout(() => {
      if (this.active !== active) return;
      active.longPress = true;
      void this.execute(this.options.setup, active.pos);
    }, this.holdMs);
    this.active = active;
  }

  release(pos: Pos): void {
    const active = this.active;
    if (active === undefined || !samePos(active.pos, pos)) return;
    this.timer.clearTimeout(active.timer);
    this.active = undefined;
    if (!active.longPress) void this.execute(this.options.capture, active.pos);
  }

  /** Cancels a press when the Stream Deck key disappears before release. */
  cancel(pos: Pos): void {
    const active = this.active;
    if (active === undefined || !samePos(active.pos, pos)) return;
    this.clearActive(active);
  }

  private cancelActive(): void {
    if (this.active !== undefined) this.clearActive(this.active);
  }

  private clearActive(active: ActivePress): void {
    this.timer.clearTimeout(active.timer);
    if (this.active === active) this.active = undefined;
  }

  private async execute(run: () => Promise<FlowResult>, pos: Pos): Promise<void> {
    try {
      this.options.onResult(await run(), pos);
    } catch {
      // ActionRunner normally converts failures to feedback; injected runners may reject.
    }
  }
}

function samePos(left: Pos, right: Pos): boolean {
  return left.row === right.row && left.col === right.col;
}
