import { Component, Input, Output, EventEmitter, AfterViewInit, ElementRef, ViewChild, ViewChildren, QueryList } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { toYMD } from '../../services/format.utils';

// presentational date-carousel field, the shell owns the 7-day window and current value.
// dateSelected fires from a chip click, dateChanged fires from the native calendar picker
@Component({
  selector: 'app-date-carousel-field',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="w-full relative">
      <!-- Hidden native date picker input anchored at the left edge so the native popup opens within the narrow chatbot window instead of overflowing to the right -->
      <input
        #calendarInput
        type="date"
        [min]="minDateStr"
        [max]="maxDateStr"
        [ngModel]="value"
        (ngModelChange)="dateChanged.emit($event)"
        class="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-1 opacity-0 pointer-events-none z-0"
      />

      <div class="w-full scroll-fade-container overflow-hidden">
        <div #chipRow class="flex gap-1.5 overflow-x-auto py-1 w-full box-border chat-scroll">
          <button
            *ngFor="let opt of dateOptions"
            #dateChip
            type="button"
            [disabled]="isStale"
            [attr.data-date]="opt.dateStr"
            (click)="dateSelected.emit(opt.dateStr)"
            class="flex flex-col items-center py-2 px-2.5 shrink-0 min-w-[54px] flex-1 rounded-xl border transition-all cursor-pointer disabled:cursor-not-allowed"
            [class.bg-brand-cyan]="value === opt.dateStr"
            [class.text-white]="value === opt.dateStr"
            [class.border-brand-cyan]="value === opt.dateStr"
            [class.bg-slate-100]="value !== opt.dateStr"
            [class.dark:bg-slate-900]="value !== opt.dateStr"
            [class.border-slate-200]="value !== opt.dateStr"
            [class.dark:border-slate-700]="value !== opt.dateStr"
            [class.text-slate-700]="value !== opt.dateStr"
            [class.dark:text-slate-300]="value !== opt.dateStr"
          >
            <span class="text-xs uppercase font-bold opacity-85 truncate">{{ opt.dayName }}</span>
            <span class="text-sm font-black my-0.5">{{ opt.dayNum }}</span>
            <span class="text-xs font-medium opacity-85 truncate">{{ opt.month }}</span>
          </button>

          <button
            *ngIf="!isStale"
            type="button"
            (click)="openCalendarPicker(calendarInput)"
            class="flex flex-col items-center justify-center py-2 px-3 shrink-0 min-w-[68px] flex-1 rounded-xl border border-brand-cyan/50 bg-brand-cyan/10 hover:bg-brand-cyan/20 text-brand-cyan transition-all cursor-pointer shadow-2xs"
          >
            <svg class="w-4 h-4 mb-0.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
            <span class="text-xs uppercase font-bold text-center leading-tight">Calendar</span>
            <span class="text-xs font-extrabold truncate">Picker 📅</span>
          </button>
        </div>
      </div>
    </div>
  `,
})
export class DateCarouselFieldComponent implements AfterViewInit {
  @Input() dateOptions: any[] = [];
  @Input() set value(v: string | null) {
    this._value = v;
    this.scrollSelectedIntoView();
  }
  get value(): string | null {
    return this._value;
  }
  @Input() isStale: boolean = false;
  @Output() dateSelected = new EventEmitter<string>();
  @Output() dateChanged = new EventEmitter<string>();

  @ViewChild('chipRow') chipRow!: ElementRef<HTMLDivElement>;
  @ViewChildren('dateChip') dateChips!: QueryList<ElementRef<HTMLButtonElement>>;

  private _value: string | null = null;

  ngAfterViewInit() {
    this.scrollSelectedIntoView();
  }

  // scrolls the selected date chip into view since the row can overflow the narrow chat window
  private scrollSelectedIntoView() {
    if (!this.value) return;
    const row = this.chipRow?.nativeElement;
    const chips = this.dateChips?.toArray();
    if (!chips || !row) return;
    const selected = chips.find((c) => c.nativeElement.getAttribute('data-date') === this.value);
    if (selected) {
      selected.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }
  }

  get minDateStr(): string {
    return toYMD(new Date());
  }

  get maxDateStr(): string {
    const d = new Date();
    d.setDate(d.getDate() + 365);
    return toYMD(d);
  }

  openCalendarPicker(input: HTMLInputElement) {
    if (this.isStale || !input) return;
    try {
      if (typeof input.showPicker === 'function') {
        input.showPicker();
      } else {
        input.focus();
        input.click();
      }
    } catch {
      try {
        input.focus();
        input.click();
      } catch {}
    }
  }
}
