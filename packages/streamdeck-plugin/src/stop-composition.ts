import {
  createStopFlow,
  type ActionFlow,
  type StopAnimationCallback,
  type StopFlowOptions,
  type StopHandlers,
  type StopSource,
  type StopStore,
} from "@phantomdeck/core";

/** Dependencies supplied by the live plugin or a source-specific CLI composition. */
export interface StopCompositionOptions {
  readonly store: StopStore;
  readonly cancelAnimation: StopAnimationCallback;
  readonly handlers?: StopHandlers;
  readonly source?: StopSource;
}

/**
 * Connects the source-neutral renderer boundary to the core Stop flow.
 *
 * The adapter accepts only the narrow cancellation callback. It does not import
 * Renderer or decide how IDE and CLI handlers perform their source-specific work.
 */
export function createStopComposition(options: StopCompositionOptions): ActionFlow {
  const flowOptions: StopFlowOptions = {
    store: options.store,
    handlers: options.handlers,
    source: options.source,
    onAcceptedStop: options.cancelAnimation,
  };
  return createStopFlow(flowOptions);
}
