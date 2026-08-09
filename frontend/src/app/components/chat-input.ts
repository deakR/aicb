import { Component, inject, signal, ElementRef, ViewChild, AfterViewInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ChatService } from '../services/chat.service';

interface SpeechRecognitionAlternative {
  readonly transcript: string;
}

interface SpeechRecognitionEvent {
  readonly resultIndex: number;
  readonly results: {
    [index: number]: {
      readonly isFinal: boolean;
      readonly length: number;
      [index: number]: SpeechRecognitionAlternative;
    };
    readonly length: number;
  };
}

interface SpeechRecognitionLike extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

function getSpeechRecognition(): SpeechRecognitionConstructor | null {
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

@Component({
  selector: 'app-chat-input',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="p-3.5 bg-slate-50/90 dark:bg-slate-900/90 backdrop-blur-md border-t border-slate-100 dark:border-slate-800/60 flex items-center gap-2 shrink-0 transition-all duration-200">
      <div class="flex-1 relative flex items-center">
        <input
          #textInput
          type="text"
          [(ngModel)]="inputValue"
          (keydown.enter)="triggerSend()"
          [disabled]="chatService.isLoading() || chatService.isFlowActive()"
          [placeholder]="chatService.isFlowActive() ? 'Please use the options above to continue.' : 'Ask anything...'"
          class="w-full text-sm sm:text-[15px] font-medium pl-5 pr-13 py-3.5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/65 rounded-full outline-none focus:border-brand-cyan focus:ring-3 focus:ring-brand-cyan/15 transition-all duration-250 disabled:opacity-55 text-slate-800 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 shadow-sm"
        />
        <button
          (click)="triggerSend()"
          [disabled]="chatService.isLoading() || chatService.isFlowActive() || !inputValue.trim()"
          class="absolute right-2 w-9 h-9 rounded-full bg-brand-cyan text-white flex items-center justify-center hover:bg-brand-cyan-dark shadow-2xs transition-all duration-200 disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:scale-100 hover:scale-105 active:scale-95 cursor-pointer border-none"
        >
          <svg class="w-4 h-4 fill-current translate-x-[1px]" viewBox="0 0 24 24"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg>
        </button>
        <button
          (click)="toggleVoiceInput()"
          [disabled]="!isVoiceSupported() || chatService.isLoading() || chatService.isFlowActive()"
          [title]="isListening() ? 'Stop voice input' : 'Voice input'"
          class="absolute right-12 w-9 h-9 rounded-full flex items-center justify-center transition-all duration-200 cursor-pointer border-none disabled:opacity-30 disabled:cursor-not-allowed"
          [ngClass]="isListening() ? 'bg-red-500 text-white animate-pulse' : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'"
        >
          <svg class="w-4.5 h-4.5 fill-current" viewBox="0 0 24 24"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z"/></svg>
        </button>
      </div>
    </div>
  `,
})
export class ChatInput implements AfterViewInit, OnDestroy {
  @ViewChild('textInput') textInput!: ElementRef<HTMLInputElement>;
  protected readonly chatService = inject(ChatService);
  inputValue = '';
  protected readonly isListening = signal(false);
  private recognition: SpeechRecognitionLike | null = null;
  private SpeechRecognitionCtor: SpeechRecognitionConstructor | null = getSpeechRecognition();
  private isStopping = false;

  ngAfterViewInit(): void {
    if (this.SpeechRecognitionCtor) {
      this.recognition = new this.SpeechRecognitionCtor();
      this.recognition.continuous = false;
      this.recognition.interimResults = true;
      this.recognition.lang = 'en-US';
      this.recognition.onresult = (event: SpeechRecognitionEvent) => {
        let interim = '';
        let final = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const transcript = result[0]?.transcript ?? '';
          if (result.isFinal) {
            final += transcript;
          } else {
            interim += transcript;
          }
        }
        this.inputValue = (final || this.inputValue) + (final ? ' ' + interim : interim);
      };
      this.recognition.onerror = (event: { error: string }) => {
        if (event.error === 'not-allowed') {
          alert('Microphone access was denied. Please allow microphone access and try again.');
        }
      };
      this.recognition.onend = () => {
        if (!this.isStopping) {
          this.isListening.set(false);
        }
      };
    }
  }

  ngOnDestroy(): void {
    this.stopVoiceInput();
  }

  isVoiceSupported(): boolean {
    return this.SpeechRecognitionCtor !== null;
  }

  toggleVoiceInput() {
    if (!this.recognition) return;
    if (this.isListening()) {
      this.stopVoiceInput();
    } else {
      this.startVoiceInput();
    }
  }

  private startVoiceInput() {
    if (!this.recognition) return;
    this.isStopping = false;
    this.isListening.set(true);
    this.inputValue = '';
    try {
      this.recognition.start();
    } catch {
      this.isListening.set(false);
    }
  }

  private stopVoiceInput() {
    if (!this.recognition) return;
    this.isStopping = true;
    this.isListening.set(false);
    this.recognition.stop();
  }

  triggerSend() {
    const text = this.inputValue.trim();
    if (!text) return;
    this.stopVoiceInput();
    this.chatService.sendMessage(text);
    this.inputValue = '';
  }
}
