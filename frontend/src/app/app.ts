import { Component, inject, ViewChild, ElementRef, effect, AfterViewInit, OnDestroy, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ChatService } from './services/chat.service';
import { AuthService } from './services/auth.service';
import { ChatHeader } from './components/chat-header';
import { ChatInput } from './components/chat-input';
import { MessageBubbleComponent, TypingIndicatorComponent } from './components/message-bubble';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    CommonModule,
    ChatHeader,
    ChatInput,
    MessageBubbleComponent,
    TypingIndicatorComponent
  ],
  templateUrl: './app.html',
  styleUrl: './app.css'
})
export class App implements AfterViewInit, OnDestroy {
  protected readonly chatService = inject(ChatService);
  protected readonly authService = inject(AuthService);
  readonly quickActionsOpen = signal(false);

  // booking flows come from the backend (GET /modules), these are the non-manifest utility screens
  private readonly utilityActions = [
    { domain: 'hospitals', label: 'Find Hospitals', icon: '🏥', query: 'Find hospitals' },
    { domain: 'emergency', label: 'Emergency Help', icon: '🚑', query: 'I need emergency help' },
    { domain: 'bloodbank', label: 'Find Blood Bank', icon: '🩸', query: 'Find a blood bank' },
    { domain: 'history', label: 'Booking History', icon: '📋', query: 'Show my booking history' },
    { domain: 'prescription', label: 'Prescriptions', icon: '📄', query: 'Show my prescriptions' },
    { domain: 'wallet', label: 'Wallet', icon: '💳', query: 'Open my wallet' },
    { domain: 'plans', label: 'Health Plans', icon: '🛡️', query: 'Show health plans' },
    { domain: 'articles', label: 'Health Articles', icon: '📰', query: 'Show health articles' },
  ];

  private readonly bookingActions = signal<Array<{ domain: string; label: string; icon: string; query?: string; example?: string }>>([]);

  /** Manifest-advertised booking flows first, then the static utility screens. */
  readonly quickActions = computed(() => [...this.bookingActions(), ...this.utilityActions]);

  /** Booking modules advertise `example`; utility screens only have `query`. */
  readonly helpExamples = computed(() =>
    this.quickActions()
      .map((action) => ({ ...action, example: (action as any).example || action.query }))
      .filter((action) => !!action.example)
  );

  private async loadBookingActions() {
    try {
      const res = await fetch('/api/modules');
      const data = await res.json();
      if (Array.isArray(data?.results)) this.bookingActions.set(data.results);
    } catch {
      // Quick-action buttons are a convenience; typing the request still works.
    }
  }

  @ViewChild('scrollContainer') private scrollContainer!: ElementRef;
  @ViewChild('chatHeaderComponent') private chatHeaderComponent!: ChatHeader;

  private resizeObserver?: ResizeObserver;
  private mutationObserver?: MutationObserver;
  /** Identifies the message + wizard step we last auto-scrolled for, so
   *  observer noise from interacting with an already-shown form (typing,
   *  dropdown open/close, slot list resizing) doesn't re-trigger a scroll. */
  private lastAutoScrolledPageKey: string | null = null;

  constructor() {
    this.loadBookingActions();

    // Reactive scroll-to-bottom effect on message/loading updates
    effect(() => {
      this.chatService.messages();
      this.chatService.isLoading();
      this.chatService.isOpen();

      this.lastAutoScrolledPageKey = this.currentPageKey;
      this.scheduleScrollToBottom();
    });

    // Success animation auto-dismiss effect
    effect(() => {
      if (this.chatService.showSuccessEvent()) {
        setTimeout(() => {
          this.chatService.showSuccessEvent.set(false);
        }, 2200);
      }
    });
  }

  ngAfterViewInit() {
    this.setupScrollObservers();
    this.scrollToBottom(true);
  }

  ngOnDestroy() {
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
    }
    if (this.mutationObserver) {
      this.mutationObserver.disconnect();
    }
  }

  private setupScrollObservers() {
    if (!this.scrollContainer?.nativeElement) return;
    const el = this.scrollContainer.nativeElement;

    // ResizeObserver watches height changes inside block components, slot loading, images, etc.
    // Guarded by currentPageKey so it only acts on genuinely new content — not
    // resizes caused by the user interacting with an already-shown form
    // (dropdown open/close, slot list expanding, validation messages, etc).
    this.resizeObserver = new ResizeObserver(() => {
      this.scrollToShowLatestIfNewPage();
    });
    this.resizeObserver.observe(el);
    Array.from(el.children).forEach((child: any) => this.resizeObserver?.observe(child));

    // MutationObserver watches for new message bubbles being appended/removed.
    // Deliberately NOT `subtree`/`characterData` — those fire on every DOM
    // change *inside* an existing message (typing, autocomplete dropdowns,
    // toggles), which was yanking the scroll position while a form was in use.
    this.mutationObserver = new MutationObserver(() => {
      this.scrollToShowLatestIfNewPage();
    });
    this.mutationObserver.observe(el, { childList: true });
  }

  /** Combines the last message's id with its active wizard step so step
   *  advances count as "new" but in-place edits to the same step don't. */
  private get currentPageKey(): string | null {
    const last = this.lastMessage;
    if (!last) return null;
    return `${last.id}:${last.journeyPageIndex ?? 0}`;
  }

  private scrollToShowLatestIfNewPage(): void {
    const key = this.currentPageKey;
    if (key === null || key === this.lastAutoScrolledPageKey) return;
    this.lastAutoScrolledPageKey = key;
    this.scrollToShowLatest();
  }

  get lastMessage(): any {
    const list = this.chatService.messages();
    return list.length > 0 ? list[list.length - 1] : null;
  }

  trackMessage(_index: number, message: { id: string }): string {
    return message.id;
  }

  onFlowEventSubmit(eventPayload: any) {
    this.chatService.sendMessage('', eventPayload, true);
    this.scheduleScrollToBottom();
  }


  scheduleScrollToBottom(): void {
    requestAnimationFrame(() => {
      this.scrollToShowLatest();
      setTimeout(() => this.scrollToShowLatest(), 120);
      setTimeout(() => this.scrollToShowLatest(), 320); // Cover 300ms tailwind CSS transitions
    });
  }

  scrollToBottom(forceInstant = false): void {
    if (this.scrollContainer?.nativeElement) {
      try {
        const el = this.scrollContainer.nativeElement;
        if (forceInstant) {
          el.scrollTop = el.scrollHeight;
        } else {
          el.scrollTo({
            top: el.scrollHeight,
            behavior: 'smooth'
          });
        }
      } catch (err) {
        console.warn('Scroll failed:', err);
      }
    }
  }

  /** True when a message's newest content is a form/wizard-style block (tall, top matters more than bottom). */
  private isFormMessage(msg: any): boolean {
    const lastPage = msg?.journeyPages?.length ? msg.journeyPages[msg.journeyPages.length - 1] : msg;
    const blocks = lastPage?.blocks;
    return Array.isArray(blocks) && blocks.some((b: any) => ['fill_form', 'object_picker', 'confirmation'].includes(b?.type));
  }

  // scrolls to bottom for plain text, but scrolls a new form/wizard message's TOP into view
  // instead, so its title and first fields aren't hidden above the fold
  scrollToShowLatest(forceInstant = false): void {
    const container = this.scrollContainer?.nativeElement;
    if (!container) return;
    const last = this.lastMessage;
    if (last?.sender === 'bot' && this.isFormMessage(last)) {
      try {
        const target = container.querySelector(`[data-message-id="${last.id}"]`);
        if (target) {
          target.scrollIntoView({ behavior: forceInstant ? 'auto' : 'smooth', block: 'start' });
          return;
        }
      } catch (err) {
        console.warn('Scroll-to-top failed:', err);
      }
    }
    this.scrollToBottom(forceInstant);
  }

  openLoginModal() {
    if (this.chatHeaderComponent) {
      this.chatHeaderComponent.showLogin.set(true);
    }
  }

  closeChat() {
    this.chatService.showCloseDialog.set(false);
    this.chatService.isOpen.set(false);
  }

  async askExample(example?: string) {
    if (!example) return;
    this.chatService.helpOpen.set(false);
    await this.chatService.sendMessage(example);
    this.scheduleScrollToBottom();
  }

  async startQuickAction(domain: string) {
    this.quickActionsOpen.set(false);
    const lastBotMessage = [...this.chatService.messages()].reverse().find((message) => message.sender === 'bot');
    const action = this.quickActions().find((item) => item.domain === domain);
    await this.chatService.startQuickAction(domain, lastBotMessage?.domain || null, action?.query);
    this.scheduleScrollToBottom();
  }


}
