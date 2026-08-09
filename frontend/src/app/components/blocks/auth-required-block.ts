import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-auth-required-block',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="p-4 my-2 rounded-2xl border border-blue-200 dark:border-blue-800/60 bg-blue-50/60 dark:bg-slate-800/80 shadow-md animate-fade-in-up w-full">
      <div class="flex items-center gap-2 mb-2">
        <div class="w-6 h-6 rounded-lg bg-brand-cyan/15 dark:bg-brand-cyan/25 flex items-center justify-center text-brand-cyan shrink-0">
          <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
        </div>
        <h4 class="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-slate-100">
          Authentication Required
        </h4>
      </div>
      <p class="text-xs text-slate-600 dark:text-slate-300 mb-3.5 leading-relaxed">
        {{ authPrompt || 'Please log in to your account to complete this action.' }}
      </p>
      <button
        (click)="login()"
        [disabled]="isStale"
        class="w-full py-2.5 text-xs font-bold rounded-xl bg-brand-cyan text-white hover:bg-brand-cyan-dark transition-colors border-none cursor-pointer shadow-sm flex items-center justify-center gap-2 active:scale-98 disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/></svg>
        <span>{{ authButtonLabel || 'Log In Now' }}</span>
      </button>
    </div>
  `,
})
export class AuthRequiredBlockComponent {
  @Input() authPrompt?: string;
  @Input() authButtonLabel?: string;
  @Input() isStale: boolean = false;
  @Output() onLogin = new EventEmitter<void>();

  login() {
    this.onLogin.emit();
  }
}
