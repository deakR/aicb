import { Component, EventEmitter, Input, Output, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ChatService } from '../services/chat.service';
import { Message } from '../models/chat-blocks';
import { isTerminalWizardStep, isWarningText } from '../services/wizard-step.utils';
import { ActionCardComponent } from './action-card';
import { BlockRendererComponent } from './blocks/block-renderer';

interface Token {
  type: 'plain' | 'amber' | 'blue' | 'green' | 'red' | 'bold' | 'italic';
  text: string;
}

@Component({
  selector: 'app-typing-indicator',
  standalone: true,
  imports: [CommonModule],
  host: { class: 'sticky bottom-0 -mx-4 -mb-4 block' },
  template: `
    <!-- Fade so the bar reads as emerging from inside the messages panel, not a separate strip. -->
    <div class="h-4 bg-gradient-to-t from-slate-50 dark:from-slate-900/90 to-transparent pointer-events-none"></div>
    <div class="flex items-center gap-2.5 px-4 pb-3 pt-1 bg-slate-50 dark:bg-slate-900/90 animate-slide-up-in">
      <div class="relative w-6 h-6 shrink-0">
        <div class="absolute inset-0 rounded-full bg-brand-cyan/40 animate-pulse-glow"></div>
        <div class="relative w-6 h-6 rounded-full bg-gradient-to-br from-brand-cyan to-brand-blue-gradient-end flex items-center justify-center shadow-sm">
          <img src="/bot-logo.png" alt="Medvibes AI" class="w-3.5 h-3.5 object-contain" />
        </div>
      </div>
      <span
        class="text-xs font-bold bg-clip-text text-transparent bg-[length:200%_100%] animate-shimmer-text"
        style="background-image: linear-gradient(90deg, rgb(100 116 139) 30%, rgb(0 153 186) 50%, rgb(100 116 139) 70%);"
      >Medvibes is thinking…</span>
    </div>
  `,
})
export class TypingIndicatorComponent {}

@Component({
  selector: 'app-message-bubble',
  standalone: true,
  host: { class: 'block w-full' },
  imports: [CommonModule, ActionCardComponent, BlockRendererComponent],
  template: `
    <div *ngIf="msg.sender === 'bot'; else userTemplate" class="flex items-end gap-2.5 w-full mb-1">
      <div class="w-8 h-8 rounded-full bg-gradient-to-br from-brand-cyan to-brand-blue-gradient-end flex items-center justify-center shrink-0 shadow-md border border-brand-cyan/20">
        <img src="/bot-logo.png" alt="Medvibes AI" class="w-5 h-5 object-contain" />
      </div>

      <div class="flex-1 min-w-0">
        <ng-container *ngIf="journeyPages.length; else regularBotPage">
          <div class="wizard-shell rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white/95 dark:bg-slate-900/95 shadow-lg my-1 w-full max-w-[42rem] animate-fade-in-up">
            <div class="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/90 border-b border-slate-200/80 dark:border-slate-700/80">
              <div class="flex items-center justify-between gap-2 mb-2">
                <div class="flex items-center gap-2">
                  <span class="w-2.5 h-2.5 rounded-full bg-brand-cyan shadow-xs shadow-brand-cyan/50 animate-pulse"></span>
                  <h4 class="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-100">
                    {{ currentDomainTitle }} Wizard
                  </h4>
                </div>
                <span class="text-[11px] font-extrabold text-brand-cyan-dark dark:text-brand-cyan bg-brand-cyan/10 dark:bg-brand-cyan/20 px-2.5 py-0.5 rounded-full flex items-center gap-1">
                  <span *ngIf="isWizardLocked" class="text-[10px]">🔒</span>
                  <span>{{ isWizardLocked ? 'Completed' : 'Step ' + (currentJourneyIndex + 1) + ' of ' + totalWizardSteps }}</span>
                </span>
              </div>

              <!-- Stepper Chips — wraps to next line if steps exceed width; locked on completion -->
              <div class="flex flex-wrap items-center gap-1.5 py-1 select-none">
                <button
                  *ngFor="let stepItem of wizardSteps; let idx = index"
                  type="button"
                  [disabled]="isWizardLocked"
                  (click)="selectJourneyPage(idx)"
                  class="flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold transition-all border"
                  [class.cursor-pointer]="!isWizardLocked"
                  [class.cursor-default]="isWizardLocked"
                  [class.opacity-90]="isWizardLocked"
                  [class.bg-brand-cyan]="idx === currentJourneyIndex"
                  [class.text-white]="idx === currentJourneyIndex"
                  [class.border-brand-cyan]="idx === currentJourneyIndex"
                  [class.shadow-2xs]="idx === currentJourneyIndex"
                  [class.bg-emerald-500\/15]="idx < currentJourneyIndex"
                  [class.text-emerald-600]="idx < currentJourneyIndex"
                  [class.dark:text-emerald-400]="idx < currentJourneyIndex"
                  [class.border-emerald-500\/30]="idx < currentJourneyIndex"
                  [class.bg-white]="idx > currentJourneyIndex && !chatService.isDarkMode()"
                  [class.dark:bg-slate-900]="idx > currentJourneyIndex"
                  [class.text-slate-500]="idx > currentJourneyIndex"
                  [class.dark:text-slate-400]="idx > currentJourneyIndex"
                  [class.border-slate-200]="idx > currentJourneyIndex"
                  [class.dark:border-slate-700]="idx > currentJourneyIndex"
                >

                  <span *ngIf="idx < currentJourneyIndex" class="w-3.5 h-3.5 rounded-full bg-emerald-500 text-white flex items-center justify-center text-[9px] font-black">✓</span>
                  <span *ngIf="idx >= currentJourneyIndex"
                    class="w-3.5 h-3.5 rounded-full flex items-center justify-center text-[10px] font-black"
                    [class.bg-brand-cyan]="idx === currentJourneyIndex"
                    [class.text-white]="idx === currentJourneyIndex"
                    [class.bg-slate-200]="idx !== currentJourneyIndex"
                    [class.dark:bg-slate-700]="idx !== currentJourneyIndex"
                    [class.text-slate-600]="idx !== currentJourneyIndex"
                  >{{ idx + 1 }}</span>
                  <span>{{ stepItem.label }}</span>
                </button>
              </div>
            </div>

            <!-- Active Step Content — only the current page renders in the DOM -->
            <div class="p-3">
              <ng-container *ngFor="let page of journeyPages; let index = index">
                <div *ngIf="index === currentJourneyIndex" class="animate-fade-in-up">
                  <ng-container
                    [ngTemplateOutlet]="pageContent"
                    [ngTemplateOutletContext]="{ $implicit: page, active: true, isWizard: true }"
                  ></ng-container>
                </div>
              </ng-container>
            </div>
          </div>
        </ng-container>

        <ng-template #regularBotPage>
          <ng-container [ngTemplateOutlet]="pageContent" [ngTemplateOutletContext]="{ $implicit: msg, active: true, isWizard: false }"></ng-container>
        </ng-template>

        <ng-template #pageContent let-page let-active="active" let-isWizard="isWizard">
          <div *ngIf="shouldRenderPageText(page, isWizard)" [class]="isWizard ? wizardTextClassFor(page) : botBubbleClassFor(page)">
            <ng-container *ngFor="let token of tokensFor(page.text)">
              <span *ngIf="token.type === 'plain'">{{ token.text }}</span>
              <span *ngIf="token.type === 'amber'" class="font-bold text-amber-800 dark:text-amber-200 bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700/60 px-2 py-0.5 rounded-md text-xs sm:text-sm shadow-2xs">{{ token.text }}</span>
              <span *ngIf="token.type === 'blue'" class="font-bold text-brand-cyan-dark dark:text-brand-cyan bg-brand-cyan/10 dark:bg-brand-cyan/20 px-1.5 py-0.5 rounded-lg text-xs">{{ token.text }}</span>
              <span *ngIf="token.type === 'green'" class="font-bold text-green-700 dark:text-green-400 bg-green-50 dark:bg-green-950/40 px-1.5 py-0.5 rounded-lg text-xs">{{ token.text }}</span>
              <span *ngIf="token.type === 'red'" class="font-bold text-red-800 dark:text-red-200 bg-red-100 dark:bg-red-950/60 border border-red-300 dark:border-amber-700/60 px-2 py-0.5 rounded-md text-xs sm:text-sm shadow-2xs">{{ token.text }}</span>
              <span *ngIf="token.type === 'bold'" class="font-extrabold text-slate-900 dark:text-slate-50">{{ token.text }}</span>
              <em *ngIf="token.type === 'italic'" class="text-slate-600 dark:text-slate-350 font-medium">{{ token.text }}</em>
            </ng-container>
          </div>

          <div *ngIf="page.suggestion" class="mt-2">
            <button
              (click)="selectSuggestion(page.suggestion)"
              [disabled]="isPageStale(active)"
              class="text-xs bg-brand-cyan/10 dark:bg-brand-cyan/20 text-brand-cyan-dark dark:text-brand-cyan border border-brand-cyan/30 px-3.5 py-1.5 rounded-xl hover:bg-brand-cyan hover:text-white transition-all font-semibold disabled:opacity-40 disabled:cursor-not-allowed border-none cursor-pointer shadow-2xs"
            >Yes, search "{{ page.suggestion }}"</button>
          </div>

          <app-block-renderer
            *ngIf="page.blocks?.length"
            [blocks]="page.blocks"
            [domain]="page.domain || page.intent"
            [step]="page.step"
            [flowState]="page.flowState"
            [sessionId]="chatService.sessionId"
            [isStale]="isPageStale(active)"
            [inWizard]="isWizard"
            (onFlowEvent)="onFlowEvent.emit($event)"
            (onLogin)="onLoginRequest.emit()"
          ></app-block-renderer>

          <app-action-card
            *ngIf="!page.blocks?.length && page.actionCard"
            [card]="page.actionCard"
            [isStale]="isPageStale(active)"
            (login)="onLoginRequest.emit()"
          ></app-action-card>
        </ng-template>
      </div>
    </div>

    <ng-template #userTemplate>
      <div class="flex justify-end w-full mb-1">
        <div class="bg-gradient-to-tr from-brand-cyan to-brand-cyan-dark text-white rounded-2xl rounded-br-xs px-4 py-3 text-sm sm:text-[15px] font-medium inline-block w-fit max-w-[88%] sm:max-w-[32rem] leading-relaxed shadow-md whitespace-pre-wrap break-words">
          {{ msg.text }}
        </div>
      </div>
    </ng-template>
  `,
})
export class MessageBubbleComponent {
  protected readonly chatService = inject(ChatService);

  @Input() msg!: Message;
  @Output() onLoginRequest = new EventEmitter<void>();
  @Output() onFlowEvent = new EventEmitter<any>();

  get journeyPages(): Message[] {
    return this.msg?.journeyPages || [];
  }

  get currentJourneyIndex(): number {
    if (!this.journeyPages.length) return 0;
    return Math.max(0, Math.min(this.msg.journeyPageIndex ?? this.journeyPages.length - 1, this.journeyPages.length - 1));
  }

  get totalWizardSteps(): number {
    if (!this.journeyPages.length) return 1;
    const lastPage = this.journeyPages[this.journeyPages.length - 1];
    const isCompleted = isTerminalWizardStep(lastPage) && lastPage.step !== 'cancelled' && lastPage.step !== 'error';

    if (isCompleted) {
      return this.journeyPages.length;
    }

    return Math.max(this.flowUi?.expectedSteps ?? 5, this.journeyPages.length);
  }

  /** Wizard labels sent by the backend manifest, if this is a manifest-driven flow. */
  private get flowUi() {
    return this.msg?.ui || this.journeyPages[0]?.ui;
  }

  get currentDomainTitle(): string {
    return this.flowUi?.title || 'Booking';
  }

  get wizardSteps(): Array<{ label: string }> {
    if (!this.journeyPages.length) return [];
    return this.journeyPages.map((page, idx) => ({ label: this.getStepLabel(page, idx) }));
  }

  private getStepLabel(page: Message, index: number): string {
    const step = String(page.step || '');
    const blockType = String(page.blocks?.[0]?.type || '');
    const ui = page.ui || this.flowUi;

    if (step === 'initial_search' || step === 'search' || (blockType === 'fill_form' && String(page.blocks?.[0]?.formType || '').includes('search'))) {
      return 'Search';
    }
    if (step === 'search_results' || blockType === 'object_picker') {
      return ui?.pickerStepLabel || 'Select Item';
    }
    if (step === 'fill_details' || step === 'select_slot') {
      return ui?.detailsStepLabel || 'Details & Slot';
    }
    if (step === 'confirm_booking' || step === 'confirm_order' || blockType === 'confirmation') {
      return 'Review & Confirm';
    }
    if (step === 'success' || step === 'pending_payment' || blockType === 'success_receipt') {
      return 'Receipt';
    }
    return `Step ${index + 1}`;
  }

  get isWizardLocked(): boolean {
    if (this.isStale) return true;
    if (!this.journeyPages.length) return false;
    return isTerminalWizardStep(this.journeyPages[this.journeyPages.length - 1]);
  }

  selectJourneyPage(index: number): void {
    if (this.isWizardLocked) return;
    this.chatService.setJourneyPage(this.msg.id, index);
  }

  isPageStale(active: boolean): boolean {
    return this.isStale || !active;
  }

  botBubbleClassFor(message: Message): string {
    if (isWarningText(message.text)) {
      return 'bg-amber-500/10 dark:bg-amber-950/40 border border-amber-400/60 dark:border-amber-700/60 rounded-2xl rounded-bl-xs px-4 py-3 text-sm sm:text-[15px] text-amber-950 dark:text-amber-100 leading-relaxed shadow-sm whitespace-pre-wrap break-words hover:shadow-md transition-all inline-block max-w-[92%] sm:max-w-[36rem] min-w-0';
    }
    return 'bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/60 rounded-2xl rounded-bl-xs px-4 py-3 text-sm sm:text-[15px] text-slate-800 dark:text-slate-100 leading-relaxed shadow-xs whitespace-pre-wrap break-words hover:shadow-md transition-shadow inline-block max-w-[92%] sm:max-w-[36rem] min-w-0';
  }

  shouldRenderPageText(page: Message, isWizard: boolean): boolean {
    if (!page?.text) return false;
    if (isWizard) {
      const cleanText = page.text.trim().replace(/:$/, '').toLowerCase();
      const firstBlock = page.blocks?.[0];
      const blockTitle = (firstBlock?.blockTitle || '').trim().toLowerCase();
      if (blockTitle && (cleanText === blockTitle || cleanText.includes(blockTitle))) {
        return false;
      }
    }
    return true;
  }

  wizardTextClassFor(message: Message): string {
    if (isWarningText(message.text)) {
      return 'bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/60 rounded-xl px-3 py-2 text-xs sm:text-sm text-amber-900 dark:text-amber-100 leading-relaxed shadow-xs whitespace-pre-wrap break-words inline-block w-full min-w-0 mb-3';
    }
    return 'text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap break-words inline-block w-full min-w-0 px-0 py-0 mb-3.5';
  }

  get isStale(): boolean {
    if (this.chatService.isLoading()) return true;
    const list = this.chatService.messages();
    const myIndex = list.indexOf(this.msg);
    if (myIndex === -1) return false;
    // Only scan messages after this one to check if superseded by a later bot reply
    for (let i = myIndex + 1; i < list.length; i++) {
      if (list[i].sender === 'bot') return true;
    }
    return false;
  }

  tokensFor(text: string): Token[] {
    if (!text) return [];
    const regex = /(<amber>.*?<\/amber>|<blue>.*?<\/blue>|<green>.*?<\/green>|<red>.*?<\/red>|\*\*.*?\*\*|\*[^*]+\*)/g;
    return text.split(regex).map((part) => {
      if (part.startsWith('<amber>') && part.endsWith('</amber>')) return { type: 'amber', text: part.slice(7, -8) };
      if (part.startsWith('<blue>') && part.endsWith('</blue>')) return { type: 'blue', text: part.slice(6, -7) };
      if (part.startsWith('<green>') && part.endsWith('</green>')) return { type: 'green', text: part.slice(7, -8) };
      if (part.startsWith('<red>') && part.endsWith('</red>')) return { type: 'red', text: part.slice(5, -6) };
      if (part.startsWith('**') && part.endsWith('**')) return { type: 'bold', text: part.slice(2, -2) };
      if (part.startsWith('*') && part.endsWith('*')) return { type: 'italic', text: part.slice(1, -1) };
      return { type: 'plain', text: part };
    });
  }

  selectSuggestion(suggestion: string): void {
    this.chatService.sendMessage(suggestion);
  }
}
