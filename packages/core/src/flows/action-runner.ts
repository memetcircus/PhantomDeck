import type { ActionId } from "../layout/types";
import type { Logger } from "../logger";
import { createSilentLogger } from "../logger";
import { BusyError } from "../automation/clipboard-session";
import { KiroNotRunning, MissingToolError, PermissionError } from "../automation/osa-error";
import { PhoneRecProcessingError } from "./phone-rec-error";
import { PromptGuard } from "../work/prompt-guard";

export type FlowFeedback = "ok" | "alert" | "ignored";

export interface FlowResult {
  readonly feedback: FlowFeedback;
}

export interface ActionFlow {
  readonly submitsPrompt?: boolean;
  run(): Promise<FlowResult> | FlowResult;
}

export type FlowCatalogue =
  | ReadonlyMap<string, ActionFlow>
  | Readonly<Record<string, ActionFlow>>;

export interface ActionNotificationPort {
  notify(title: string, message: string): Promise<void>;
}

export const PHONE_REC_TOOL_GUIDANCE =
  "ffprobe and ffmpeg are both supplied by the ffmpeg package. Install with brew install ffmpeg, then restart or reload Stream Deck so the plugin can see the installation.";

export function missingToolNotification(error: MissingToolError): string {
  if (error.reason === "gui-path-mismatch") {
    return `Found ${error.tool}, but Stream Deck's inherited GUI PATH could not launch it. ${PHONE_REC_TOOL_GUIDANCE}`;
  }
  return `Missing required tool: ${error.tool}. ${PHONE_REC_TOOL_GUIDANCE}`;
}

export interface ActionRunnerOptions {
  flows: FlowCatalogue;
  /** The guard is injectable so tests and the store can share its lifecycle. */
  promptGuard?: PromptGuard;
  /** Alias kept for callers that name the dependency after its class. */
  guard?: PromptGuard;
  /** The automation layer supplies user-visible macOS notifications. */
  automation?: ActionNotificationPort;
  notify?: ActionNotificationPort["notify"];
  logger?: Logger;
}

/**
 * Runs a catalogue flow behind the prompt guard and turns all failures into
 * feedback. A key press must never create a rejected promise at the plugin
 * boundary, including when a flow or its error notification rejects.
 */
export class ActionRunner {
  private readonly guard: PromptGuard;
  private readonly logger: Logger;
  private readonly notify?: ActionNotificationPort["notify"];

  constructor(private readonly options: ActionRunnerOptions) {
    this.logger = options.logger ?? createSilentLogger();
    this.guard =
      options.promptGuard ??
      options.guard ??
      new PromptGuard({ now: () => Date.now(), logger: this.logger });
    this.notify = options.notify ?? options.automation?.notify.bind(options.automation);
  }

  /** Disarms the prompt guard when the hook server receives a SUBMIT event. */
  onSubmit(): void {
    this.guard.onSubmit();
  }

  /** Lets the owner poll the guard without running an action. */
  poll(): void {
    this.guard.poll();
  }

  async run(actionId: ActionId | string): Promise<FlowResult> {
    try {
      const flow = this.lookup(actionId);
      if (flow === undefined) {
        return await this.fail(actionId, new Error(`No flow registered for action ${actionId}`));
      }

      if (this.guard.shouldDrop(flow.submitsPrompt === true)) {
        return { feedback: "ignored" };
      }

      const result = await flow.run();
      const normalized = this.result(result);
      if (flow.submitsPrompt === true && normalized.feedback === "ok") this.guard.arm();
      return normalized;
    } catch (error) {
      return await this.fail(actionId, error);
    }
  }

  private lookup(actionId: string): ActionFlow | undefined {
    const flows = this.options.flows;
    if (flows instanceof Map) return flows.get(actionId);
    return (flows as Readonly<Record<string, ActionFlow>>)[actionId];
  }

  private result(result: FlowResult): FlowResult {
    if (result?.feedback === "ok" || result?.feedback === "alert" || result?.feedback === "ignored") {
      return result;
    }
    throw new Error("Flow returned an invalid result");
  }

  private async notifySafely(title: string, message: string): Promise<void> {
    if (this.notify === undefined) return;
    try {
      await this.notify(title, message);
    } catch {
      this.logger.warn("Action error notification failed");
    }
  }

  private async fail(actionId: string, error: unknown): Promise<FlowResult> {
    this.logger.error(
      `Action ${actionId} failed`,
      error instanceof Error ? error.name : "UnknownError",
    );

    // Deliberately do not include arbitrary error text in logs or notifications:
    // flow failures can contain prompt, clipboard or file contents.
    if (error instanceof BusyError) return { feedback: "ignored" };

    if (error instanceof PhoneRecProcessingError) {
      await this.notifySafely("Phone Rec failed", error.message);
    } else if (error instanceof PermissionError) {
      await this.notifySafely("Permission required", error.message);
    } else if (error instanceof MissingToolError) {
      await this.notifySafely("Tool required", missingToolNotification(error));
    } else if (error instanceof KiroNotRunning) {
      await this.notifySafely("Kiro unavailable", error.message);
    } else if (error instanceof BusyError) {
      await this.notifySafely("Action unavailable", error.message);
    }
    return { feedback: "alert" };
  }
}
