import { Message } from '../models/chat-blocks';

export function classifyJourneyUpdate(
  data: any,
  payload: any,
  activeJourneyMessageId: string | null
): { isJourneyResponse: boolean; isJourneyEvent: boolean } {
  // The backend stamps `ui` onto every manifest-driven booking response, so
  // its presence identifies a wizard flow without the UI holding a list of
  // known domains — a new module is picked up automatically.
  const isJourneyDomain = !!data.ui;
  const hasFlowBlock = Array.isArray(data.blocks) && data.blocks.some((block: any) =>
    ['fill_form', 'object_picker', 'confirmation', 'success_receipt', 'auth_required'].includes(block?.type)
  );
  const isJourneyResponse = Array.isArray(data.blocks) && (isJourneyDomain || hasFlowBlock);
  const isJourneyEvent = payload?.type === 'flow_event' &&
    (isJourneyDomain || !!activeJourneyMessageId);

  return { isJourneyResponse, isJourneyEvent };
}

interface JourneyMergeResult {
  messages: Message[];
  activeJourneyMessageId: string | null;
}

export function mergeJourneyMessage(
  prev: Message[],
  newBotMsg: Message,
  opts: {
    incomingMsgId?: string;
    isJourneyEvent: boolean;
    isJourneyResponse: boolean;
    activeJourneyMessageId: string | null;
    isTerminalStep: boolean;
    isBackAction?: boolean;
  }
): JourneyMergeResult {
  const { incomingMsgId, isJourneyEvent, isJourneyResponse, isTerminalStep, isBackAction } = opts;
  let { activeJourneyMessageId } = opts;

  const next = [...prev];
  let targetIdx = -1;

  // A wizard card is any bot message that has journeyPages.
  // This is reliable regardless of what blocks the top-level message carries —
  // it survives success_receipt, pending_payment, and any other step update.
  const isWizardCard = (m: Message) =>
    m.sender === 'bot' && (m.journeyPages?.length ?? 0) > 0;

  if (isJourneyEvent || isJourneyResponse) {
    // 1. Pinned ID — most reliable. Set while the flow is active.
    if (activeJourneyMessageId) {
      targetIdx = next.findIndex((m) => m.id === activeJourneyMessageId);

      // Rare edge case: pinned ID exists but card was removed. Scan for any wizard.
      if (targetIdx === -1) {
        for (let i = next.length - 1; i >= 0; i--) {
          if (isWizardCard(next[i])) { targetIdx = i; break; }
        }
      }
    }

    // 2. Incoming message ID match (when no pinned ID)
    if (targetIdx === -1 && incomingMsgId) {
      targetIdx = next.findIndex((m) => m.sender === 'bot' && m.id === incomingMsgId);
    }
  }

  if (targetIdx !== -1) {
    const previous = next[targetIdx];
    const previousPages = previous.journeyPages?.length ? previous.journeyPages : [previous];
    const currentPageIndex = Math.min(previous.journeyPageIndex ?? previousPages.length - 1, previousPages.length - 1);
    const journeyId = previous.id;
    // A 'back' response re-renders the step the user is returning to, not a
    // new step forward — replace that earlier page instead of appending a
    // duplicate, or the step counter grows every time Back is pressed.
    const insertAt = isBackAction ? Math.max(0, currentPageIndex - 1) : currentPageIndex + 1;
    const page = { ...newBotMsg, id: `${journeyId}:page:${insertAt}` };
    const journeyPages = [...previousPages.slice(0, insertAt), page];
    next[targetIdx] = {
      ...page,
      id: journeyId,
      journeyPages,
      journeyPageIndex: journeyPages.length - 1,
    };

    // Only clear the pin on explicit cancellation or error.
    // Keep it alive through receipt/success so status-check follow-ups still
    // find this wizard. startQuickAction will reset it for a fresh flow.
    activeJourneyMessageId = isTerminalStep ? null : journeyId;

    return {
      messages: next.filter((m) => m.id === journeyId || !isWizardCard(m)),
      activeJourneyMessageId,
    };
  }

  const journeyMessage = isJourneyResponse
    ? { ...newBotMsg, journeyPages: [{ ...newBotMsg }], journeyPageIndex: 0 }
    : newBotMsg;

  if (isJourneyResponse) {
    activeJourneyMessageId = journeyMessage.id;
  }

  // When starting fresh, clean up any prior wizard cards from the message list.
  return {
    messages: [...next, journeyMessage].filter(
      (m) => m.id === journeyMessage.id || !isWizardCard(m)
    ),
    activeJourneyMessageId,
  };
}
