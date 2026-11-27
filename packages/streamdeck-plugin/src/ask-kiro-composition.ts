import {
  ActionRunner,
  createBasketFlow,
  createChatFocusStrategy,
  createOpsFilePromptFlow,
  createMediaChatFocusStrategy,
  createPromptSendFlow,
  createPromptSendFlows,
  createScreenshotFlow,
  createScreenRecordFlow,
  createSnippetPasteFlow,
  createPhoneRecFlow,
  createStructFlow,
  createSnippetPasteFlows,
  createVoiceFlow,
  createPhoneReceiver,
  PROMPTS,
  type ActionFlow,
  type ActionNotificationPort,
  type AutomationPort,
  type BasketFlow,
  type ChatFocusConfig,
  type Logger,
  type PhoneReceiver,
  type PhoneRecFlowOptions,
  type VoiceFlowOptions,
} from "@phantomdeck/core";

export interface AskKiroCompositionOptions {
  readonly automation: AutomationPort;
  /** Path of the file in Kiro's active editor for the Ops keys. Without it every Ops key alerts and sends nothing. */
  readonly activeFile?: () => Promise<string | null>;
  readonly config: ChatFocusConfig & Pick<VoiceFlowOptions, "dictationShortcut">;
  readonly logger: Logger;
  readonly phoneReceiver?: PhoneReceiver;
  readonly phoneRecEnvironment?: PhoneRecFlowOptions;
  readonly phoneSetupFlow?: ActionFlow;
  readonly additionalFlows?: ReadonlyMap<string, ActionFlow>;
}

export interface AskKiroComposition {
  readonly basket: BasketFlow;
  readonly catalogue: ReadonlyMap<string, ActionFlow>;
  readonly runner: ActionRunner;
}

const ACTIVATION_ONLY_SPECS: ReadonlySet<string> = new Set(["specs.check-done", "specs.bugfix", "specs.generate"]);

/** Creates the live prompt, snippet and Ask Kiro ActionRunner catalogue. */
export function createAskKiroComposition(options: AskKiroCompositionOptions): AskKiroComposition {
  const focus = createChatFocusStrategy(options.automation, options.config);
  const mediaFocus = createMediaChatFocusStrategy(options.automation);
  // The basket flush only activates Kiro: the chat focus key (Cmd+L) would attach the editor selection,
  // which is still there after the last add, as a chip next to the pasted items. The user clicks into the chat first.
  const basket = createBasketFlow({
    automation: options.automation,
    focus: mediaFocus,
    logger: options.logger,
  });
  // Git prompts and the Check Done, Bugfix Spec and Generate Spec keys use the
  // activation-only focus strategy; every other prompt uses the configured one.
  const isGitPrompt = (id: string): boolean => id.startsWith("git.");
  const activeFile = options.activeFile ?? (async () => null);
  const isActivationOnly = (id: string): boolean => isGitPrompt(id) || ACTIVATION_ONLY_SPECS.has(id);
  const promptFlows = [...createPromptSendFlows(options.automation, focus)]
    .filter(([id]) => !isActivationOnly(id) && !id.startsWith("ops."));
  // Ops keys attach the active editor file as a `#[[file:<path>]]` reference, after the configured chat focus.
  const opsFlows = Object.keys(PROMPTS)
    .filter((id) => id.startsWith("ops."))
    .map((id) => [id, createOpsFilePromptFlow(PROMPTS[id as keyof typeof PROMPTS], options.automation, focus, activeFile)] as const);
  const gitPromptFlows = Object.keys(PROMPTS)
    .filter(isGitPrompt)
    .map((id) => [id, createPromptSendFlow(PROMPTS[id as keyof typeof PROMPTS], options.automation, mediaFocus)] as const);
  const specsFlows = [
    ["specs.check-done", createPromptSendFlow(PROMPTS["specs.check-done"], options.automation, mediaFocus)],
    ["specs.bugfix", createSnippetPasteFlow(PROMPTS["specs.bugfix"], options.automation, mediaFocus, { leadingSpace: false })],
    ["specs.generate", createPromptSendFlow(PROMPTS["specs.generate"], options.automation, mediaFocus)],
  ] as const;
  const snippetFlows = createSnippetPasteFlows(options.automation, mediaFocus);
  const phoneReceiver = options.phoneReceiver ?? createPhoneReceiver();
  const catalogue = new Map<string, ActionFlow>([
    ["ask-kiro", basket],
    ["screenshot", createScreenshotFlow(options.automation, mediaFocus)],
    ["rec.screen", createScreenRecordFlow(options.automation, mediaFocus)],
    ["rec.phone", createPhoneRecFlow(options.automation, mediaFocus, phoneReceiver, options.phoneRecEnvironment)],
    ["voice", createVoiceFlow({
      automation: options.automation,
      focus: mediaFocus,
      dictationShortcut: options.config.dictationShortcut,
    })],
    ...(options.phoneSetupFlow === undefined ? [] : [["rec.phone-setup", options.phoneSetupFlow] as const]),
    ...promptFlows,
    ...opsFlows,
    ...gitPromptFlows,
    ...specsFlows,
    ["go", createPromptSendFlow(PROMPTS.go, options.automation, mediaFocus)],
    ["struct", createStructFlow(options.automation, mediaFocus)],
    ...snippetFlows,
    ...(options.additionalFlows === undefined ? [] : [...options.additionalFlows.entries()]),
  ]);
  const notificationPort: ActionNotificationPort = options.automation;
  const runner = new ActionRunner({
    flows: catalogue,
    automation: notificationPort,
    logger: options.logger,
  });
  return { basket, catalogue, runner };
}
