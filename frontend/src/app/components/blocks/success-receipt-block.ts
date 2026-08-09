import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';
import { openExternalUrl } from '../../services/open-external-link.util';

@Component({
  selector: 'app-success-receipt-block',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="p-4 my-2 rounded-2xl border border-green-200 dark:border-green-800/60 bg-green-50/60 dark:bg-green-950/30 shadow-card animate-fade-in-up w-full">
      <div class="flex items-center gap-2 mb-3">
        <div class="w-6 h-6 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
          <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>
        </div>
        <h4 class="text-xs font-bold uppercase tracking-wider text-emerald-900 dark:text-emerald-300">
          {{ actionLink ? 'Reservation Summary' : 'Booking Receipt' }}
        </h4>
      </div>

      <div *ngIf="receiptLines && receiptLines.length > 0" class="divide-y divide-green-100 dark:divide-green-900/40 bg-white/90 dark:bg-slate-800/90 rounded-xl p-3.5 mb-3 border border-green-100 dark:border-green-900/40">
        <div *ngFor="let line of receiptLines" class="py-2 flex justify-between items-center text-xs gap-3">
          <span class="text-slate-500 dark:text-slate-400 font-medium shrink-0">{{ line.label }}</span>
          <span class="font-bold text-slate-800 dark:text-slate-100 text-right truncate">{{ line.value }}</span>
        </div>
      </div>

      <a
        *ngIf="actionLink"
        [href]="actionLink.url"
        target="_blank"
        (click)="openLink($event, actionLink.url)"
        class="inline-flex items-center justify-center gap-2 w-full text-center py-2.5 text-xs font-bold rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 transition-colors no-underline shadow-sm active:scale-98"
      >
        <span>{{ actionLink.label }}</span>
        <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>
      </a>
      <button
        *ngIf="statusLink"
        type="button"
        (click)="statusCheck.emit(statusLink.payload)"
        class="mt-2 inline-flex items-center justify-center gap-2 w-full text-center py-2.5 text-xs font-bold rounded-xl border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300 bg-transparent hover:bg-emerald-100/60 dark:hover:bg-emerald-900/30 transition-colors"
      >
        {{ statusLink.label }}
      </button>
      <button
        *ngIf="statusLink"
        type="button"
        (click)="onCancel.emit()"
        class="mt-2 inline-flex items-center justify-center gap-1.5 w-full text-center py-2 text-xs font-semibold rounded-xl bg-rose-500/5 dark:bg-rose-950/20 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 border border-rose-500/20 transition-colors"
      >
        <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        <span>Cancel & Start Over</span>
      </button>
    </div>
  `,
})
export class SuccessReceiptBlockComponent {
  @Input() receiptLines?: Array<{ label: string; value: string }>;
  @Input() actionLink?: { label: string; url: string };
  @Input() statusLink?: { label: string; payload: Record<string, any> };
  @Output() statusCheck = new EventEmitter<Record<string, any>>();
  @Output() onCancel = new EventEmitter<void>();

  openLink(event: Event, url?: string): void {
    event.preventDefault();
    if (url) openExternalUrl(url);
  }
}
