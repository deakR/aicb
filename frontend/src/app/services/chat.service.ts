import { Injectable, signal, computed, inject } from '@angular/core';
import { AuthService } from './auth.service';
import { isTerminalWizardStep } from './wizard-step.utils';
import { Message } from '../models/chat-blocks';
import { classifyJourneyUpdate, mergeJourneyMessage } from './journey-merge.util';
import { exportChatAsPdf } from './chat-export.util';

function newId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        const v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
      });
}

@Injectable({
  providedIn: 'root',
})
export class ChatService {
  private readonly authService = inject(AuthService);
  private activeJourneyMessageId: string | null = null;

  readonly sessionId = this.getOrCreateSessionId();
  readonly messages = signal<Message[]>([]);
  readonly isOpen = signal(true);
  readonly isDarkMode = signal(true);
  readonly isLoading = signal(false);
  readonly showCloseDialog = signal(false);
  readonly helpOpen = signal(false);
  readonly showSuccessEvent = signal(false);
  // set briefly when a click is dropped because a previous request is still in flight,
  // so it looks like "still working" instead of a bug
  readonly busyNotice = signal(false);
  private busyNoticeTimer?: ReturnType<typeof setTimeout>;

  readonly isFlowActive = computed(() => {
    const msgs = this.messages();
    // Check backwards for any bot message that is an active wizard card.
    // We use journeyPages presence (not block type) because the wizard card's
    // top-level blocks get overwritten on every step update and are unreliable.
    for (let i = msgs.length - 1; i >= 0; i--) {
      const m = msgs[i];
      if (m.sender !== 'bot') continue;
      if ((m.journeyPages?.length ?? 0) > 0) {
        const lastPage = m.journeyPages![m.journeyPages!.length - 1];
        return !isTerminalWizardStep(lastPage);
      }
      // Non-wizard bot message — check its own blocks
      const blocks = m.blocks;
      if (!blocks || blocks.length === 0) return false;
      return blocks.some((b: any) => b.type !== 'success_receipt');
    }
    return false;
  });
  


  constructor() {
    this.initGreeting();
    this.authService.validateSession(this.sessionId).then(() => {
      // Only refresh the greeting if the user hasn't started chatting yet —
      // session validation can invalidate the stale cached user this.initGreeting()
      // optimistically greeted, and the header would otherwise disagree with it.
      if (this.messages().length <= 1) {
        this.initGreeting();
      }
    });
    this.clearBackendFlow();
    this.requestUserLocation();
  }

  private getOrCreateSessionId(): string {
    let saved = sessionStorage.getItem('medvibes_session_id');
    if (!saved) {
      saved = newId();
      sessionStorage.setItem('medvibes_session_id', saved);
    }
    return saved;
  }

  initGreeting() {
    this.activeJourneyMessageId = null;
    const hour = new Date().getHours();
    const tod = hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : 'Evening';
    const userObj = this.authService.currentUser();
    const greetingName = userObj && userObj.name !== 'Guest' ? userObj.name.split(' ')[0] : 'Guest';
    
    this.messages.set([
      {
        id: newId(),
        sender: 'bot',
      text: `Good ${tod}, ${greetingName}!\n\nI can help with:\n- Doctor appointments\n- Video consultations\n- Medicines\n- Vaccinations\n- Lab tests\n- Hospitals and emergency help\n- Blood banks\n- Booking history, prescriptions, wallets, plans, and health articles\n\nHow can I help today?`,
      },
    ]);
  }

  private clearBackendFlow() {
    fetch('/api/clear-flow', {
      method: 'POST',
      headers: {
        'x-session-id': this.sessionId,
      },
    }).catch((err) => console.warn('Failed to clear active flow:', err));
  }

  private requestUserLocation() {
    if (!localStorage.getItem('mv_user_lat') && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          localStorage.setItem('mv_user_lat', String(pos.coords.latitude));
          localStorage.setItem('mv_user_lng', String(pos.coords.longitude));
        },
        (err) => console.warn('Geolocation denied or error:', err)
      );
    }
  }

  private flashBusyNotice() {
    clearTimeout(this.busyNoticeTimer);
    this.busyNotice.set(true);
    this.busyNoticeTimer = setTimeout(() => this.busyNotice.set(false), 1500);
  }

  async sendMessage(text: string, payload: any = null, silent = false) {
    const trimmed = text.trim();
    if (!trimmed && !payload) return;
    if (this.isLoading()) {
      this.flashBusyNotice();
      return;
    }

    // A typed message (no payload) is always a fresh user-initiated request,
    // never a continuation of an existing wizard — those only happen via
    // flow_event (button clicks), and the input is disabled while a wizard
    // is actually active. Clear any stale pin (kept alive after success for
    // payment-status follow-ups) so this doesn't get appended onto a
    // completed wizard from an earlier, unrelated booking.
    if (!payload) {
      this.activeJourneyMessageId = null;
    }

    // Cancel always routes to a pre-filled search form, which looks like a
    // normal in-progress step on the wire (step: 'initial_search') — so
    // mergeJourneyMessage can't infer "start a fresh wizard" from the
    // response alone. resetsJourney says so explicitly.
    if (payload?.resetsJourney) {
      this.activeJourneyMessageId = null;
    }

    if (!silent) {
      this.messages.update((prev) => [...prev, { id: newId(), sender: 'user', text: trimmed }]);
    }



    this.isLoading.set(true);

    try {
      const lat = localStorage.getItem('mv_user_lat');
      const lng = localStorage.getItem('mv_user_lng');
      const location = lat && lng ? { lat: parseFloat(lat), lng: parseFloat(lng) } : undefined;

      const response = await fetch('/bot', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-session-id': this.sessionId,
        },
        body: JSON.stringify({ message: trimmed, location, payload }),
      });

      const data = await response.json();



      if (data.requiresAuth && this.authService.currentUser()) {
        await this.authService.logout(this.sessionId);
        data.text = 'Session expired due to server restart. Please log in again.';
      }

      // Use explicit isSuccess flag from backend instead of fragile text-scanning
      if (data.isSuccess) {
        this.showSuccessEvent.set(true);
      }

      const txt = data.text || data.content || '';

      // Keep one visible journey card for each active booking flow. Search,
      // selection, slot, and confirmation responses update that card in place.
      const incomingMsgId: string | undefined = data.messageId;
      const { isJourneyResponse, isJourneyEvent } = classifyJourneyUpdate(data, payload, this.activeJourneyMessageId);

      const newBotMsg: Message = {
        id: incomingMsgId || newId(),
        sender: 'bot',
        text: txt,
        actionCard: data.actionCard || null,
        intent: data.intent || null,
        suggestion: data.suggestion || null,
        requiresAuth: data.requiresAuth || false,
        pendingMessage: data.pendingMessage || null,
        rawLlm: data.rawLlm || null,
        domain: data.domain || null,
        step: data.step || null,
        blocks: data.blocks || null,
        flowState: data.flowState || null,
        ui: data.ui || undefined,
      };

      this.messages.update((prev) => {
        const result = mergeJourneyMessage(prev, newBotMsg, {
          incomingMsgId,
          isJourneyEvent,
          isJourneyResponse,
          activeJourneyMessageId: this.activeJourneyMessageId,
          isTerminalStep: data.step === 'cancelled' || data.step === 'error',
          isBackAction: payload?.type === 'flow_event' && payload?.action === 'back',
        });
        this.activeJourneyMessageId = result.activeJourneyMessageId;
        return result.messages;
      });
    } catch (error) {
      console.error('Backend connection failed:', error);
      this.messages.update((prev) => [
        ...prev,
        {
          id: newId(),
          sender: 'bot',
          text: "Sorry, I'm having trouble connecting. Please try again.",
        },
      ]);
    } finally {
      this.isLoading.set(false);
    }
  }

  setJourneyPage(messageId: string, pageIndex: number): void {
    this.messages.update((messages) => messages.map((message) => {
      if (message.id !== messageId || !message.journeyPages?.length) return message;
      const boundedIndex = Math.max(0, Math.min(pageIndex, message.journeyPages.length - 1));
      const page = message.journeyPages[boundedIndex];
      return { ...message, ...page, id: message.id, journeyPageIndex: boundedIndex, journeyPages: message.journeyPages };
    }));
  }

  async startQuickAction(domain: string, currentDomain: string | null = null, query?: string): Promise<void> {
    if (this.isLoading()) {
      this.flashBusyNotice();
      return;
    }

    // Reset the journey pin so the new flow always creates a fresh wizard card,
    // not appending to a previously completed one.
    this.activeJourneyMessageId = null;

    // A menu action is a deliberate switch. Clear the server flow first so
    // the new module cannot inherit a provider, slot, or confirmation state.
    if (this.isFlowActive() || currentDomain) {
      await fetch('/api/clear-flow', {
        method: 'POST',
        headers: { 'x-session-id': this.sessionId },
      }).catch((err) => console.warn('Failed to clear active flow:', err));
    }

    if (query) {
      await this.sendMessage(query);
      return;
    }

    await this.sendMessage('', {
      type: 'flow_event',
      domain,
      step: 'initial_search',
      action: 'search',
      data: {},
    }, true);
  }

  exportPdf() {
    exportChatAsPdf(this.messages());
  }
}
