import { action, SingletonAction } from "@elgato/streamdeck";
import type { KeyDownEvent, KeyUpEvent, WillAppearEvent, WillDisappearEvent } from "@elgato/streamdeck";
import type { KeyRegistry, FlowResult, Pos, PressEffect, RunEffect } from "@phantomdeck/core";
import type { KeyHandle, PluginDeckPort } from "./deck-port";
import type { PhoneRecGesture } from "./phone-rec-gesture";

export const SLOT_ACTION_UUID = "com.phantomdeck.deck.slot";

/** The parts of an SDK key event the slot action reads. Tests build this shape. */
export interface SlotEvent {
  action: KeyHandle & { id: string };
  payload: { coordinates?: { row: number; column: number } };
}

/**
 * Narrows an SDK event to what the slot action reads. The slot is declared as a Keypad
 * action in the manifest, so its action is a key action; multi-action payloads have no coordinates.
 */
function slotEvent(ev: WillAppearEvent | WillDisappearEvent | KeyDownEvent | KeyUpEvent): SlotEvent {
  const payload = ev.payload as { coordinates?: { row: number; column: number } };
  return { action: ev.action as unknown as SlotEvent["action"], payload };
}

export interface SlotActionOptions {
  store: {
    keyAppeared(pos: Pos): void;
    keyLost(pos: Pos): void;
    press(pos: Pos): PressEffect | undefined;
  };
  registry: KeyRegistry;
  deck: PluginDeckPort;
  /** Runs the effect returned by the store and presents its feedback on the pressed key. */
  runner?: { run(actionId: string): Promise<FlowResult> };
  /**
   * Receives a `KEY` effect of a contributed key (`ContributionHost`, design X1).
   * With `keyDown`, `keyUp` and `cancel` (X10) the host may defer a press to a hold
   * gesture; a host with only `press` gets the press at key-down.
   */
  contributions?: {
    press(effect: KeyEffect): Promise<FlowResult>;
    keyDown?(effect: KeyEffect, pos: Pos, feedback: (result: FlowResult) => void): void;
    keyUp?(pos: Pos): void;
    cancel?(pos: Pos): void;
  };
  /** Defers the Phone Rec action until release so a long hold can open QR setup. */
  phoneGesture?: PhoneRecGesture;
  /** Called after a key is registered and the store knows it, so the plugin can draw it. */
  onKeyVisible?: (pos: Pos) => void;
}

/** Applies a flow result to the pressed Stream Deck key. */
export async function applyFlowFeedback(
  deck: Pick<PluginDeckPort, "showOk" | "showAlert">,
  pos: Pos,
  result: FlowResult,
): Promise<void> {
  if (result.feedback === "ok") await deck.showOk(pos);
  else if (result.feedback === "alert") await deck.showAlert(pos);
}

type KeyEffect = Extract<PressEffect, { type: "KEY" }>;

function isRunEffect(value: unknown): value is RunEffect {
  return typeof value === "object" && value !== null && (value as { type?: unknown }).type === "RUN";
}

function isKeyEffect(value: unknown): value is KeyEffect {
  return typeof value === "object" && value !== null && (value as { type?: unknown }).type === "KEY";
}

/** Stream Deck coordinates to a grid position. Undefined for anything off the 5x3 grid. */
export function toPos(coordinates: { row: number; column: number } | undefined): Pos | undefined {
  if (coordinates === undefined) return undefined;
  const { row, column } = coordinates;
  if (!Number.isInteger(row) || !Number.isInteger(column)) return undefined;
  if (row < 0 || row > 2 || column < 0 || column > 4) return undefined;
  return { row, col: column } as Pos;
}

/**
 * The single action of the plugin (R2.5). Every key of the profile is an instance of it;
 * what a key does depends on the screen, which the store decides.
 * Events without coordinates (multi-action) are ignored.
 */
@action({ UUID: SLOT_ACTION_UUID })
export class SlotAction extends SingletonAction {
  /** Position of each known key id, so willDisappear does not depend on its payload. */
  private readonly known = new Map<string, Pos>();

  constructor(private readonly opts: SlotActionOptions) {
    super();
  }

  override onWillAppear(sdkEvent: WillAppearEvent): void {
    const ev = slotEvent(sdkEvent);
    const pos = toPos(ev.payload.coordinates);
    if (pos === undefined) return;
    const { id } = ev.action;
    this.known.set(id, pos);
    this.opts.registry.register(id, pos);
    this.opts.deck.attach(id, pos, ev.action);
    this.opts.store.keyAppeared(pos);
    this.opts.onKeyVisible?.(pos);
  }

  override onWillDisappear(sdkEvent: WillDisappearEvent): void {
    const ev = slotEvent(sdkEvent);
    const { id } = ev.action;
    const pos = this.known.get(id) ?? toPos(ev.payload.coordinates);
    if (pos === undefined) return;
    this.known.delete(id);
    this.opts.contributions?.cancel?.(pos);
    this.opts.phoneGesture?.cancel(pos);
    this.opts.registry.unregister(id);
    this.opts.deck.detach(id, pos);
    this.opts.store.keyLost(pos);
  }

  override onKeyDown(sdkEvent: KeyDownEvent): void {
    const ev = slotEvent(sdkEvent);
    const pos = toPos(ev.payload.coordinates);
    if (pos === undefined) return;
    const effect = this.opts.store.press(pos);
    if (isKeyEffect(effect)) {
      this.pressContributed(effect, pos);
      return;
    }
    if (!isRunEffect(effect) || this.opts.runner === undefined) return;
    if (effect.action === "rec.phone" && this.opts.phoneGesture !== undefined) {
      this.opts.phoneGesture.start(pos);
      return;
    }
    this.runEffect(effect.action, pos);
  }

  /** Every key-up goes to the contribution host (X10) and then to the phone gesture. */
  override onKeyUp(sdkEvent: KeyUpEvent): void {
    const ev = slotEvent(sdkEvent);
    const pos = toPos(ev.payload.coordinates);
    if (pos === undefined) return;
    this.opts.contributions?.keyUp?.(pos);
    this.opts.phoneGesture?.release(pos);
  }

  private pressContributed(effect: KeyEffect, pos: Pos): void {
    const host = this.opts.contributions;
    if (host === undefined) return;
    if (host.keyDown !== undefined) {
      host.keyDown(effect, pos, (result) => {
        void applyFlowFeedback(this.opts.deck, pos, result).catch(() => undefined);
      });
      return;
    }
    void host
      .press(effect)
      .then((result) => applyFlowFeedback(this.opts.deck, pos, result))
      // ContributionHost.press never rejects; this guard protects the SDK callback from a custom host.
      .catch(() => undefined);
  }

  private runEffect(actionId: string, pos: Pos): void {
    if (this.opts.runner === undefined) return;
    void this.opts.runner
      .run(actionId)
      .then((result) => applyFlowFeedback(this.opts.deck, pos, result))
      // ActionRunner contains flow failures. This final guard also protects the
      // SDK event callback if a custom runner violates that contract.
      .catch(() => undefined);
  }
}
