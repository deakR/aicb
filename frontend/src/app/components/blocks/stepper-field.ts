import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

@Component({
  selector: 'app-stepper-field',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="flex items-center gap-2">
      <button
        type="button"
        [disabled]="isStale || value <= min"
        (click)="decrement()"
        class="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 font-bold text-sm text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700 transition-all flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
      >-</button>
      <input
        type="number"
        [min]="min"
        [max]="max"
        [disabled]="isStale"
        [ngModel]="value"
        (ngModelChange)="onInputChange($event)"
        class="w-16 py-1.5 px-2 text-center text-xs sm:text-sm font-black rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-brand-cyan box-border transition-all [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
      />
      <button
        type="button"
        [disabled]="isStale || value >= max"
        (click)="increment()"
        class="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 font-bold text-sm text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700 transition-all flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
      >+</button>
    </div>
  `,
})
export class StepperFieldComponent {
  @Input() value: number = 1;
  @Input() min: number = 1;
  @Input() max: number = 99;
  @Input() isStale: boolean = false;
  @Output() valueChange = new EventEmitter<number>();

  increment() {
    if (this.value < this.max) this.valueChange.emit(this.value + 1);
  }

  decrement() {
    if (this.value > this.min) this.valueChange.emit(this.value - 1);
  }

  onInputChange(raw: any) {
    let val = parseInt(raw, 10);
    if (isNaN(val) || val < this.min) val = this.min;
    if (val > this.max) val = this.max;
    this.valueChange.emit(val);
  }
}
