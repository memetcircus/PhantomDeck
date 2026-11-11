import type { StoreSnapshot } from "../store";
import type { ActionFlow, FlowResult } from "./action-runner";

/** Work sources that can own a Stop action. The CLI source is registered by the CLI package. */
export type StopSource = "ide" | "cli";

export type StopHandler = () => void | Promise<void>;

/** Synchronous, source-neutral animation invalidation for an accepted Stop. */
export type StopAnimationCallback = () => void;

/** Handlers are keyed by work source so the CLI package can add its own implementation. */
export type StopHandlers = Readonly<Partial<Record<StopSource, StopHandler>>>;

type StopHandlerCollection = StopHandlers | ReadonlyMap<StopSource, StopHandler>;

export interface StopStore {
  getSnapshot(): Pick<StoreSnapshot, "workActive">;
  stopKey(): void;
}

export interface StopFlowOptions {
  readonly store: StopStore;
  readonly handlers?: StopHandlerCollection;
  readonly source?: StopSource;
  readonly onAcceptedStop?: StopAnimationCallback;
}

/** Create the core Stop handler map. The IDE handler only releases the deck through the store. */
export function createStopHandlers(store: StopStore): StopHandlers {
  return { ide: () => store.stopKey() };
}

/**
 * Create the Stop flow.
 *
 * An idle press returns alert feedback, which the key surface renders with showAlert. A working
 * IDE press invokes STOP_KEY through the store and returns ignored feedback, so it performs no
 * automation and shows no extra notification.
 */
export function createStopFlow(
  options: StopFlowOptions,
): ActionFlow;
export function createStopFlow(
  store: StopStore,
  handlers?: StopHandlers,
  source?: StopSource,
): ActionFlow;
export function createStopFlow(
  optionsOrStore: StopFlowOptions | StopStore,
  positionalHandlers?: StopHandlers,
  positionalSource?: StopSource,
): ActionFlow {
  const options: StopFlowOptions = "store" in optionsOrStore
    ? optionsOrStore
    : {
        store: optionsOrStore,
        handlers: positionalHandlers,
        source: positionalSource,
      };
  const handlers = options.handlers ?? createStopHandlers(options.store);
  const source = options.source ?? "ide";

  return {
    submitsPrompt: false,
    run: async (): Promise<FlowResult> => {
      if (!options.store.getSnapshot().workActive) return { feedback: "alert" };

      const handler = handlers instanceof Map
        ? handlers.get(source)
        : (handlers as Readonly<Partial<Record<StopSource, StopHandler>>>)[source];
      if (handler === undefined) return { feedback: "ignored" };

      options.onAcceptedStop?.();
      await handler();
      return { feedback: "ignored" };
    },
  };
}
