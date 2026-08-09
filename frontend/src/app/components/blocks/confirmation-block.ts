import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-confirmation-block',
  standalone: true,
  host: { class: 'block w-full' },
  imports: [CommonModule],
  template: `
    <div [class]="inWizard ? 'w-full' : 'p-4 my-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/90 shadow-card animate-fade-in-up w-full'" [class.opacity-65]="isStale" [class.pointer-events-none]="isStale">
      <!-- Block header — hidden inside wizard (stepper chip already labels the step) -->
      <div *ngIf="!inWizard" class="flex items-center gap-2 mb-3">
        <div class="w-6 h-6 rounded-lg bg-brand-cyan/10 text-brand-cyan flex items-center justify-center shrink-0">
          <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/></svg>
        </div>
        <h4 class="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-100">
          {{ blockTitle || 'Review Details' }}
        </h4>
      </div>

      <div *ngIf="summary" class="divide-y divide-slate-100 dark:divide-slate-700/60 bg-slate-50 dark:bg-slate-900/60 rounded-xl p-3.5 mb-4 border border-slate-100 dark:border-slate-800/80">
        <div *ngFor="let item of summary | keyvalue: keepOrder" class="py-2 flex justify-between items-center text-xs gap-3">
          <span class="text-slate-500 dark:text-slate-400 font-medium shrink-0">{{ item.key }}</span>
          <span class="font-bold text-slate-800 dark:text-slate-100 text-right truncate">{{ item.value }}</span>
        </div>
      </div>

      <div class="flex flex-col gap-2">
        <button
          (click)="confirm()"
          [disabled]="isStale"
          class="w-full py-3 px-4 text-xs sm:text-sm font-black rounded-xl bg-gradient-to-r from-emerald-500 via-teal-500 to-brand-cyan hover:from-emerald-400 hover:via-teal-400 hover:to-brand-cyan text-white uppercase tracking-wider transition-all duration-200 cursor-pointer shadow-md shadow-emerald-500/25 hover:shadow-lg hover:shadow-emerald-500/40 hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.99] flex items-center justify-center gap-2 border-none disabled:opacity-40 disabled:cursor-not-allowed disabled:transform-none disabled:shadow-none"
        >
          <svg *ngIf="!isStale" class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
          <span>{{ isStale ? 'Done' : (confirmLabel || 'Confirm') }}</span>
        </button>
        <button
          *ngIf="!isStale"
          (click)="cancel()"
          class="w-full py-2 text-xs font-semibold rounded-xl bg-rose-500/5 dark:bg-rose-950/20 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 border border-rose-500/20 transition-all cursor-pointer flex items-center justify-center gap-1.5"
        >
          <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          <span>{{ cancelLabel || 'Cancel' }}</span>
        </button>
      </div>
    </div>
  `,
})
export class ConfirmationBlockComponent {
  @Input() summary?: Record<string, string>;
  @Input() confirmLabel?: string;
  @Input() cancelLabel?: string;
  @Input() blockTitle?: string;
  @Input() isStale: boolean = false;
  @Input() inWizard: boolean = false;
  @Output() onConfirm = new EventEmitter<void>();
  @Output() onCancel = new EventEmitter<void>();

  keepOrder = () => 0;

  confirm() {
    if (this.isStale) return;
    this.onConfirm.emit();
  }

  cancel() {
    if (this.isStale) return;
    this.onCancel.emit();
  }
}
