import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { FormFieldOption } from '../../models/chat-blocks';

// editable text input with a filtered options dropdown, for select fields with searchable: true.
// owns its own open/closed + filter state; the shell only supplies the option list and value
@Component({
  selector: 'app-select-autocomplete-field',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="relative w-full">
      <input
        type="text"
        [ngModel]="value"
        (ngModelChange)="onInput($event)"
        (focus)="isOpen = true"
        [placeholder]="placeholder"
        [disabled]="isStale"
        autocomplete="off"
        class="w-full px-3.5 py-2.5 pr-10 text-xs sm:text-sm rounded-xl border bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:outline-none box-border disabled:opacity-75"
        [class.border-rose-500]="isInvalid"
        [class.border-slate-200]="!isInvalid"
        [class.dark:border-slate-700]="!isInvalid"
        [class.focus:border-brand-cyan]="!isInvalid"
      />
      <svg class="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>
      <div *ngIf="isOpen && filteredOptions.length > 0" class="w-full mt-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-sm overflow-hidden max-h-48 overflow-y-auto">
        <button
          *ngFor="let opt of filteredOptions"
          type="button"
          (click)="selectOption(opt)"
          class="w-full text-left px-3 py-2.5 text-xs text-slate-700 dark:text-slate-200 hover:bg-brand-cyan/10 border-b last:border-b-0 border-slate-100 dark:border-slate-700"
        >{{ opt.label }}</button>
      </div>
    </div>
  `,
})
export class SelectAutocompleteFieldComponent {
  @Input() options: FormFieldOption[] = [];
  @Input() value: string | number | null = null;
  @Input() placeholder?: string;
  @Input() isStale: boolean = false;
  @Input() isInvalid: boolean = false;
  @Output() valueChange = new EventEmitter<string | number>();

  isOpen = false;

  get filteredOptions(): FormFieldOption[] {
    const query = String(this.value || '').trim().toLowerCase();
    if (!query) return this.options.slice(0, 30);
    return this.options
      .filter((opt) => `${opt.label} ${opt.value}`.toLowerCase().includes(query))
      .slice(0, 30);
  }

  onInput(raw: string) {
    this.isOpen = true;
    this.valueChange.emit(raw);
  }

  selectOption(opt: FormFieldOption) {
    this.isOpen = false;
    this.valueChange.emit(opt.value);
  }
}
