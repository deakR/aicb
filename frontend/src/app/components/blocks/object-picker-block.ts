import { Component, Input, Output, EventEmitter, OnChanges, SimpleChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ObjectPickerItem } from '../../models/chat-blocks';

@Component({
  selector: 'app-object-picker-block',
  standalone: true,
  host: { class: 'block w-full' },
  imports: [CommonModule],
  template: `
    <div [class]="inWizard ? 'flex flex-col gap-2 w-full' : 'flex flex-col gap-2 my-2 w-full max-w-full overflow-hidden box-border animate-fade-in-up'" [class.opacity-65]="isStale" [class.pointer-events-none]="isStale">
      <div class="grid grid-cols-1 gap-2 w-full">
        <div
          *ngFor="let item of displayedItems"
          class="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/90 shadow-card hover:shadow-card-hover transition-all duration-200 flex items-center justify-between gap-3 box-border"
        >
          <img
            *ngIf="item.imageUrl"
            [src]="item.imageUrl"
            (error)="onImageError($event)"
            alt=""
            class="w-11 h-11 rounded-full object-cover shrink-0 border border-slate-200 dark:border-slate-700"
          />
          <div class="flex-1 min-w-0">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100 truncate">
                {{ item.title }}
              </span>
              <span *ngIf="item.rxRequired || item.isPrescriptionRequired" class="px-1.5 py-0.5 rounded text-xs font-extrabold bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-300/80 dark:border-red-800/80 shrink-0">
                Rx Required
              </span>
              <span *ngIf="item.badge" class="px-2 py-0.5 rounded-md text-xs font-bold bg-brand-cyan/10 text-brand-cyan shrink-0">
                {{ item.badge }}
              </span>
            </div>
            <p *ngIf="item.subtitle" class="text-xs text-slate-500 dark:text-slate-400 truncate mt-1 whitespace-pre-line leading-relaxed">
              {{ item.subtitle }}
            </p>
            <div *ngIf="item.price" class="text-xs font-bold text-brand-cyan mt-1">
              Rs. {{ item.price.toFixed(2) }}
            </div>
            <a
              *ngIf="item.linkUrl"
              [href]="item.linkUrl"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1 text-xs font-semibold text-brand-cyan hover:underline mt-1.5 cursor-pointer"
            >
              <span>{{ item.linkLabel || 'View details' }}</span>
              <svg class="w-3 h-3 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
                <polyline points="15 3 21 3 21 9"/>
                <line x1="10" y1="14" x2="21" y2="3"/>
              </svg>
            </a>
          </div>
          <button
            (click)="selectItem(item)"
            [disabled]="isStale"
            class="px-4 py-2 text-xs font-black rounded-xl bg-gradient-to-r from-teal-500 to-brand-cyan hover:from-teal-400 hover:to-brand-cyan text-white uppercase tracking-wider transition-all duration-200 cursor-pointer border-none shrink-0 shadow-sm shadow-brand-cyan/20 hover:shadow-md hover:shadow-brand-cyan/30 hover:scale-102 active:scale-98 disabled:opacity-40 disabled:cursor-not-allowed disabled:transform-none"
          >
            <span>{{ isStale ? 'Selection submitted' : 'Select' }}</span>
          </button>
        </div>
      </div>

      <button
        *ngIf="items && items.length > visibleCount"
        (click)="showMore()"
        type="button"
        [disabled]="isStale"
        class="w-full py-2 text-xs font-bold text-brand-cyan bg-brand-cyan/10 hover:bg-brand-cyan/20 rounded-xl transition-all cursor-pointer border-none mt-1 flex items-center justify-center gap-1.5 shadow-2xs disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <span>Show 5 More ({{ items.length - visibleCount }} remaining)</span>
        <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>
      </button>

      <button
        *ngIf="!isStale"
        (click)="cancelFlow()"
        type="button"
        class="w-full py-2 text-xs font-semibold rounded-xl bg-rose-500/5 dark:bg-rose-950/20 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 border border-rose-500/20 transition-all cursor-pointer flex items-center justify-center gap-1.5 mt-2"
      >
        <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        <span>Cancel</span>
      </button>
    </div>
  `,
})
export class ObjectPickerBlockComponent implements OnChanges {
  @Input() items: ObjectPickerItem[] = [];
  @Input() isStale: boolean = false;
  @Input() inWizard: boolean = false;
  @Output() onSelect = new EventEmitter<any>();
  @Output() onCancel = new EventEmitter<void>();

  visibleCount = 5;

  ngOnChanges(changes: SimpleChanges) {
    if (changes['items']) {
      this.visibleCount = 5;
    }
  }

  get displayedItems(): ObjectPickerItem[] {
    return (this.items || []).slice(0, this.visibleCount);
  }

  showMore() {
    this.visibleCount += 5;
  }

  selectItem(item: ObjectPickerItem) {
    if (this.isStale) return;
    this.onSelect.emit(item.payload || item);
  }

  cancelFlow() {
    if (this.isStale) return;
    this.onCancel.emit();
  }

  onImageError(event: Event) {
    (event.target as HTMLImageElement).style.display = 'none';
  }
}
