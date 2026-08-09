import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';
import { openExternalUrl } from '../services/open-external-link.util';

@Component({
  selector: 'app-action-card',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="mt-2.5 w-full action-card shadow-sm transition-all duration-300" [class.opacity-60]="isStale" [class.pointer-events-none]="isStale">
      <div class="px-4 pt-3.5 pb-1">
        <div class="flex items-center justify-between gap-2">
          <p class="text-sm font-bold text-slate-800 dark:text-slate-100">{{ card.title }}</p>
          <span *ngIf="card.rating" class="shrink-0 text-xs font-extrabold bg-yellow-100 dark:bg-yellow-900/40 text-yellow-800 dark:text-yellow-400 border border-yellow-200 dark:border-yellow-700/50 px-2 py-0.5 rounded-full flex items-center gap-1">
            {{ card.rating | number:'1.2-2' }} ★
          </span>
        </div>
        <span *ngIf="card.badge" class="inline-block mt-1.5 text-xs font-black uppercase tracking-wider text-brand-cyan bg-brand-cyan/10 dark:bg-brand-cyan/20 border border-brand-cyan/20 px-2 py-0.5 rounded-md">
          {{ card.badge }}
        </span>
        <p class="text-xs text-slate-600 dark:text-slate-350 mt-1.5 mb-1 leading-relaxed whitespace-pre-line break-words">
          <ng-container *ngIf="card.medicineName && descriptionParts.length > 1; else plainDescription">
            <span>{{ descriptionParts[0] }}</span>
            <span class="font-bold text-brand-cyan bg-brand-cyan/10 px-1 rounded">
              {{ card.medicineName }}
            </span>
            <span>{{ descriptionParts.slice(1).join(card.medicineName) }}</span>
          </ng-container>
          <ng-template #plainDescription>
            {{ card.description }}
          </ng-template>
        </p>
      </div>
      <div class="px-4 pb-3.5 pt-2">
        <button *ngIf="isAuthCard" [disabled]="isStale" (click)="login.emit()" class="flex items-center justify-center gap-1.5 w-full min-h-[44px] bg-gradient-to-r from-brand-cyan to-brand-blue-gradient-end text-white text-xs font-bold py-2.5 rounded-xl hover:shadow-md hover:scale-[1.01] active:scale-98 transition-all duration-200 border-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed">
          {{ card.buttonText }}
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="9 18 15 12 9 6"/></svg>
        </button>
        <a *ngIf="!isAuthCard" [class.pointer-events-none]="isStale" [attr.tabindex]="isStale ? -1 : null" (click)="openLink($event, card.link)" [href]="card.link" target="_blank" rel="noopener noreferrer" class="flex items-center justify-center gap-1.5 w-full min-h-[44px] bg-gradient-to-r from-brand-cyan to-brand-blue-gradient-end text-white text-xs font-bold py-2.5 rounded-xl hover:shadow-md hover:scale-[1.01] active:scale-98 transition-all duration-200 no-underline border-none cursor-pointer">
          {{ card.buttonText }}
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="9 18 15 12 9 6"/></svg>
        </a>
      </div>
    </div>
  `,
})
export class ActionCardComponent {
  @Input() card: any;
  @Input() isStale: boolean = false;
  @Output() login = new EventEmitter<void>();

  get isAuthCard(): boolean {
    return this.card?.link === '#login';
  }

  get descriptionParts(): string[] {
    if (!this.card || !this.card.description || !this.card.medicineName) return [];
    return this.card.description.split(this.card.medicineName);
  }

  openLink(event: Event, url?: string): void {
    event.preventDefault();
    if (!this.isStale && url && url !== '#login') {
      openExternalUrl(url);
    }
  }
}
