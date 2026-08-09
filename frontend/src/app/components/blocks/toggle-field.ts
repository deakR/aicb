import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormFieldOption } from '../../models/chat-blocks';

@Component({
  selector: 'app-toggle-field',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="flex gap-1.5 bg-slate-100 dark:bg-slate-900/90 p-1.5 rounded-xl w-full box-border border border-slate-200/60 dark:border-slate-800">
      <button
        *ngFor="let opt of options"
        type="button"
        [disabled]="isStale"
        (click)="valueChange.emit(opt.value)"
        class="flex-1 py-2 px-3 text-xs font-bold rounded-lg border cursor-pointer transition-all disabled:cursor-not-allowed"
        [class.bg-brand-cyan/15]="value === opt.value"
        [class.text-brand-cyan]="value === opt.value"
        [class.dark:text-cyan-300]="value === opt.value"
        [class.border-brand-cyan/60]="value === opt.value"
        [class.shadow-2xs]="value === opt.value"
        [class.bg-transparent]="value !== opt.value"
        [class.border-transparent]="value !== opt.value"
        [class.text-slate-600]="value !== opt.value"
        [class.dark:text-slate-400]="value !== opt.value"
      >
        {{ opt.label }}
      </button>
    </div>
  `,
})
export class ToggleFieldComponent {
  @Input() options: FormFieldOption[] = [];
  @Input() value: string | number | null = null;
  @Input() isStale: boolean = false;
  @Output() valueChange = new EventEmitter<string | number>();
}
