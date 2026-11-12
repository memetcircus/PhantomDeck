import {
  ActionRunner,
  createBasketFlow,
  createChatFocusStrategy,
  createMediaChatFocusStrategy,
  createOpenRepoFlow,
  createPromptSendFlow,
  createPromptSendFlows,
  createScreenshotFlow,
  createScreenRecordFlow,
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
  type OriginValidator,
  type RepositoryRootPort,
  type PhoneRecFlowOptions,
  type VoiceFlowOptions,
} from "@phantomdeck/core";

export interface AskKiroCompositionOptions {
  readonly automation: AutomationPort;
  readonly config: ChatFocusConfig & Pick<VoiceFlowOptions, "dictationShortcut">;
  readonly logger: Logger;
  /** Source of the current repository path for Open Repo. */
  readonly repositoryRoots?: RepositoryRootPort;
  readonly originValidator?: OriginValidator;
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

/** Creates the live prompt, snippet and Ask Kiro ActionRunner catalogue. */
export function createAskKiroComposition(options: AskKiroCompositionOptions): AskKiroComposition {
  const focus = createChatFocusStrategy(options.automation, options.config);
  const mediaFocus = createMediaChatFocusStrategy(options.automation);
  const basket = createBasketFlow({
    automation: options.automation,
    focus,
    logger: options.logger,
  });
  // Git prompts use the activation-only focus strategy; every other prompt uses the configured one.
  const isGitPrompt = (id: string): boolean => id.startsWith("git.");
  const promptFlows = [...createPromptSendFlows(options.automation, focus)].filter(([id]) => !isGitPrompt(id));
  const gitPromptFlows = Object.keys(PROMPTS)
    .filter(isGitPrompt)
    .map((id) => [id, createPromptSendFlow(PROMPTS[id as keyof typeof PROMPTS], options.automation, mediaFocus)] as const);
  const openRepoFlow = createOpenRepoFlow({
    roots: options.repositoryRoots ?? { currentRepositoryPath: async () => undefined },
    automation: options.automation,
    logger: options.logger,
    ...(options.originValidator === undefined ? {} : { validator: options.originValidator }),
  });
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
    ...gitPromptFlows,
    ["git.open-repo", openRepoFlow],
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
