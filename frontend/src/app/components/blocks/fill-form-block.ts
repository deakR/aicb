import { Component, Input, Output, EventEmitter, OnInit, OnChanges, SimpleChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { formatSlotTime, toYMD } from '../../services/format.utils';
import { TimeSlotsFieldComponent } from './time-slots-field';
import { DateCarouselFieldComponent } from './date-carousel-field';
import { PatientSelectorFieldComponent, FamilyMemberSelection } from './patient-selector-field';
import { LocationAutocompleteFieldComponent } from './location-autocomplete-field';
import { ToggleFieldComponent } from './toggle-field';
import { StepperFieldComponent } from './stepper-field';
import { SelectAutocompleteFieldComponent } from './select-autocomplete-field';
import { FormField, ChatBlockDataSource } from '../../models/chat-blocks';

@Component({
  selector: 'app-fill-form-block',
  standalone: true,
  host: { class: 'block w-full' },
  imports: [
    CommonModule,
    FormsModule,
    TimeSlotsFieldComponent,
    DateCarouselFieldComponent,
    PatientSelectorFieldComponent,
    LocationAutocompleteFieldComponent,
    ToggleFieldComponent,
    StepperFieldComponent,
    SelectAutocompleteFieldComponent,
  ],
  template: `
    <div [class]="inWizard ? 'w-full' : 'p-4 my-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/90 shadow-md animate-fade-in-up w-full box-border'" [class.opacity-65]="isStale">
      <!-- Block header — hidden inside wizard (stepper chip already labels the step) -->
      <div *ngIf="blockTitle && !inWizard" class="flex items-center gap-2 mb-3">
        <span class="w-2.5 h-2.5 rounded-full bg-brand-cyan shrink-0 shadow-xs shadow-brand-cyan/50"></span>
        <h4 class="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-100">{{ blockTitle }}</h4>
      </div>

      <!-- Completed forms stay recoverable without keeping the full form open. -->
      <div *ngIf="isStale" class="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-900/60 px-3 py-2.5">
        <div class="flex items-center justify-between gap-3">
          <span class="text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Completed</span>
          <button
            type="button"
            (click)="onEdit.emit()"
            class="text-xs font-bold text-brand-cyan hover:text-brand-cyan-dark dark:hover:text-cyan-300 bg-transparent border-none cursor-pointer px-1 py-0.5"
          >Edit</button>
        </div>
        <div *ngIf="summaryItems.length > 0" class="flex flex-wrap gap-1.5 mt-2">
          <span *ngFor="let item of summaryItems" class="inline-flex items-center gap-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] text-slate-600 dark:text-slate-300">
            <span class="font-semibold text-slate-400 dark:text-slate-500">{{ item.label }}:</span>
            <span class="font-bold max-w-[180px] truncate">{{ item.value }}</span>
          </span>
        </div>
      </div>

      <div [class.hidden]="isStale">

      <div
        *ngIf="validationError"
        class="mb-3.5 p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-600 dark:text-rose-400 text-xs font-bold flex items-center gap-2 shadow-2xs"
      >
        <svg class="w-4 h-4 shrink-0 text-rose-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
        <span>{{ validationError }}</span>
      </div>

      <div class="space-y-3.5 w-full">
        <div *ngFor="let field of fields" class="flex flex-col gap-1.5 w-full">
          <label class="text-xs font-bold text-slate-700 dark:text-slate-200">
            {{ field.label }}<span *ngIf="field.required" class="text-rose-500 ml-0.5" aria-hidden="true">*</span>
          </label>

          <app-location-autocomplete-field
            *ngIf="field.type === 'location_autocomplete'"
            [value]="formValues[field.id]"
            [placeholder]="field.placeholder"
            [isStale]="isStale"
            [isInvalid]="isFieldInvalid(field)"
            (valueChange)="onLocationValueChange(field.id, $event)"
            (coordinatesChange)="onLocationCoordinatesChange($event)"
            (locationError)="validationError = $event"
          ></app-location-autocomplete-field>

          <input
            *ngIf="field.type === 'text' || field.type === 'tel'"
            [type]="field.type"
            [(ngModel)]="formValues[field.id]"
            (ngModelChange)="onInputChange(field.id)"
            [placeholder]="field.placeholder || ''"
            [disabled]="isStale"
            class="w-full px-3.5 py-2.5 text-xs sm:text-sm rounded-xl border bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:outline-none transition-all box-border disabled:opacity-75"
            [class.border-rose-500]="validationError && isSearchTargetField(field.id) && !formValues[field.id]"
            [class.ring-2]="validationError && isSearchTargetField(field.id) && !formValues[field.id]"
            [class.ring-rose-500/20]="validationError && isSearchTargetField(field.id) && !formValues[field.id]"
            [class.border-slate-200]="!(validationError && isSearchTargetField(field.id) && !formValues[field.id])"
            [class.dark:border-slate-700]="!(validationError && isSearchTargetField(field.id) && !formValues[field.id])"
            [class.focus:border-brand-cyan]="!(validationError && isSearchTargetField(field.id) && !formValues[field.id])"
          />

          <app-select-autocomplete-field
            *ngIf="field.type === 'select' && field.searchable"
            [options]="field.options || []"
            [value]="formValues[field.id]"
            [placeholder]="field.placeholder || ('Search ' + field.label)"
            [isStale]="isStale"
            [isInvalid]="isFieldInvalid(field)"
            (valueChange)="onAutocompleteFieldChange(field.id, $event)"
          ></app-select-autocomplete-field>

          <select
            *ngIf="field.type === 'select' && !field.searchable"
            [(ngModel)]="formValues[field.id]"
            (ngModelChange)="onInputChange(field.id)"
            [disabled]="isStale"
            class="w-full px-3.5 py-2.5 text-xs sm:text-sm rounded-xl border bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:outline-none box-border disabled:opacity-75"
            [class.border-rose-500]="isFieldInvalid(field)"
            [class.ring-2]="isFieldInvalid(field)"
            [class.ring-rose-500\/20]="isFieldInvalid(field)"
            [class.border-slate-200]="!isFieldInvalid(field)"
            [class.dark:border-slate-700]="!isFieldInvalid(field)"
            [class.focus:border-brand-cyan]="!isFieldInvalid(field)"
          >
            <option value="">Select {{ field.label }}</option>
            <option *ngFor="let opt of field.options || []" [ngValue]="opt.value">
              {{ opt.label }}
            </option>
          </select>

          <app-toggle-field
            *ngIf="field.type === 'toggle'"
            [options]="field.options || []"
            [value]="formValues[field.id]"
            [isStale]="isStale"
            (valueChange)="setFieldValue(field.id, $event)"
          ></app-toggle-field>

          <app-stepper-field
            *ngIf="field.type === 'stepper'"
            [value]="formValues[field.id] || field.min || 1"
            [min]="field.min || 1"
            [max]="field.max || 99"
            [isStale]="isStale"
            (valueChange)="setFieldValue(field.id, $event)"
          ></app-stepper-field>

          <app-patient-selector-field
            *ngIf="field.type === 'patient_selector'"
            [value]="formValues[field.id]"
            [sessionId]="sessionId"
            [isStale]="isStale"
            [familyMemberId]="formValues['familyMemberId']"
            (patientTypeChange)="onPatientTypeChange(field.id, $event)"
            (familyMemberSelected)="onFamilyMemberSelected($event)"
          ></app-patient-selector-field>

          <app-date-carousel-field
            *ngIf="field.type === 'date_carousel'"
            [dateOptions]="dateOptions"
            [value]="formValues['dateStr']"
            [isStale]="isStale"
            (dateSelected)="selectDate($event)"
            (dateChanged)="onCalendarDateChange($event)"
          ></app-date-carousel-field>

          <app-time-slots-field
            *ngIf="field.type === 'time_slots'"
            [dataSource]="dataSource"
            [flowState]="flowState"
            [dateStr]="formValues['dateStr']"
            [consultationType]="formValues['consultationType']"
            [sessionId]="sessionId"
            [isStale]="isStale"
            (slotSelected)="onSlotSelected($event)"
          ></app-time-slots-field>

        </div>
      </div>

      <button
        (click)="submitForm()"
        [disabled]="!canSubmit()"
        class="w-full mt-4 py-3 px-4 text-xs sm:text-sm font-black rounded-xl bg-gradient-to-r from-teal-500 via-brand-cyan to-blue-600 hover:from-teal-400 hover:via-brand-cyan hover:to-blue-500 text-white uppercase tracking-wider transition-all duration-200 cursor-pointer shadow-md shadow-brand-cyan/25 hover:shadow-lg hover:shadow-brand-cyan/40 hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.99] flex items-center justify-center gap-2 border-none disabled:opacity-40 disabled:cursor-not-allowed disabled:transform-none disabled:shadow-none"
      >
        <span>{{ isStale ? 'Done' : (submitLabel || 'Continue') }}</span>
        <svg *ngIf="!isStale" class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>
      </button>

      <button
        *ngIf="canGoBack && !isStale"
        type="button"
        (click)="goBack()"
        class="w-full mt-2 py-2 text-xs font-semibold rounded-xl bg-transparent text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 border-none cursor-pointer transition-colors flex items-center justify-center gap-1"
      >
        <svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="15 18 9 12 15 6"/></svg>
        Change Selection
      </button>

      <button
        *ngIf="!isStale"
        type="button"
        (click)="cancelFlow()"
        class="w-full mt-2 py-2 text-xs font-semibold rounded-xl bg-rose-500/5 dark:bg-rose-950/20 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 border border-rose-500/20 cursor-pointer transition-all flex items-center justify-center gap-1.5"
      >
        <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        <span>Cancel</span>
      </button>
      </div>
    </div>
  `,
})
export class FillFormBlockComponent implements OnInit, OnChanges {
  @Input() fields: FormField[] = [];
  @Input() submitLabel?: string;
  @Input() submitStep?: string;
  @Input() blockTitle?: string;  // dynamic header title from block schema
  @Input() formType?: string;
  @Input() emptyQueryError?: string; // domain-specific message from the manifest's searchForm
  @Input() dataSource?: ChatBlockDataSource;
  @Input() flowState?: any;
  @Input() sessionId: string = '';
  @Input() isStale: boolean = false;
  @Input() inWizard: boolean = false;
  @Input() canGoBack: boolean = false;
  @Output() onSubmit = new EventEmitter<any>();
  @Output() onBack = new EventEmitter<void>();
  @Output() onCancel = new EventEmitter<void>();
  @Output() onEdit = new EventEmitter<void>(); // reopens a completed form

  private fieldsInitialized = false; // guard: only merge flowState on first init

  formValues: Record<string, any> = {};
  dateOptions: any[] = [];

  get summaryItems(): Array<{ label: string; value: string }> {
    const data = { ...(this.flowState || {}), ...this.formValues };

    const items: Array<{ label: string; value: string }> = [];
    for (const field of this.fields) {
      const id = field.id;
      let value = data[id];
      if (id === 'patientType' && value === 'Family Member') {
        value = data.familyName ? `Family Member (${data.familyName})` : value;
      }
      if (id === 'timeSlotId' && data.slotObj?.startTime) value = formatSlotTime(data.slotObj.startTime);
      if (field.options?.length) {
        value = field.options.find((option: any) => String(option.value) === String(value))?.label || value;
      }
      if (value === undefined || value === null || String(value).trim() === '') continue;
      const label = field.label || id;
      items.push({ label: label.replace(/\s*\([^)]*\)/, ''), value: String(value) });
      if (items.length >= 5) break;
    }
    return items;
  }

  ngOnInit() {
    // Angular calls ngOnChanges (with firstChange=true) before ngOnInit on
    // first mount; ngOnChanges' `!this.fieldsInitialized` branch above may
    // already have run initForm() and set the flag. Don't redo it here —
    // that would double-fire fetchSlots()/loadFamilyMembers().
    if (!this.fieldsInitialized) {
      this.initForm();
      this.fieldsInitialized = true;
    }
  }

  ngOnChanges(changes: SimpleChanges) {
    // Only reinitialize if the fields themselves changed (e.g., switching form type).
    // Do NOT re-merge when only flowState or dataSource changes after init —
    // that would wipe any edits the user has already made in the form.
    if (changes['fields'] && !changes['fields'].firstChange) {
      this.fieldsInitialized = false;
      this.formValues = {};
      this.initForm();
      this.fieldsInitialized = true;
    } else if (!this.fieldsInitialized) {
      this.initForm();
      this.fieldsInitialized = true;
    }
    // Note: dataSource/dateStr/consultationType changes after init no longer
    // need handling here — app-time-slots-field re-fetches reactively off its
    // own @Input() bindings.
  }

  private initForm() {
    if (this.fields) {
      for (const field of this.fields) {
        if (field.defaultValue !== undefined && this.formValues[field.id] === undefined) {
          this.formValues[field.id] = field.defaultValue;
        }
      }
    }

    // Merge flowState into form values ONLY on first initialization (not on re-renders).
    // Flow state must take precedence over a new field's defaultValue: for example,
    // a patient selected as "Family Member" in the search form must remain selected
    // when the separate slot-selection form is rendered.
    if (this.flowState && !this.fieldsInitialized) {
      // Apply carried flow values over defaults. Later input/dataSource changes
      // must not wipe edits made in this form instance.
      for (const [key, value] of Object.entries(this.flowState)) {
        if (value !== undefined && value !== null) {
          this.formValues[key] = value;
        }
      }
    }

    if (this.hasFieldType('date_carousel')) {
      this.initDateOptions();
    }
  }

  private hasFieldType(type: string): boolean {
    return !!this.fields?.some((f) => f.type === type);
  }

  /** Toggle and stepper fields self-manage their own click/increment logic
   *  and just report the resolved value back up. */
  setFieldValue(fieldId: string, value: any) {
    this.formValues[fieldId] = value;
    // If a time_slots field is present, its [consultationType] input binding
    // picks up this change and re-fetches reactively — no manual trigger needed.
  }

  onCalendarDateChange(pickedDate: string) {
    if (!pickedDate) return;
    this.formValues['dateStr'] = pickedDate;
    this.initDateOptions(pickedDate);
    // [dateStr] input binding on app-time-slots-field re-fetches reactively.
  }

  private initDateOptions(centerDateStr?: string) {
    const options: any[] = [];
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    
    let startDate = new Date();
    if (centerDateStr) {
      try {
        const parts = centerDateStr.split('-');
        if (parts.length === 3) {
          startDate = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
        }
      } catch {}
    }

    for (let i = 0; i < 7; i++) {
      const d = new Date(startDate);
      d.setDate(startDate.getDate() + i);
      const dayName = days[d.getDay()];
      const dayNum = String(d.getDate());
      const month = months[d.getMonth()];
      const dateStr = toYMD(d);
      options.push({ dayName, dayNum, month, dateStr });
    }
    this.dateOptions = options;
    
    if (!this.formValues['dateStr'] && options.length > 0) {
      this.formValues['dateStr'] = options[0].dateStr;
    }
  }

  selectDate(dateStr: string) {
    this.formValues['dateStr'] = dateStr;
    // [dateStr] input binding on app-time-slots-field re-fetches reactively.
  }

  onSlotSelected(slot: any) {
    this.formValues['timeSlotId'] = slot.id;
    this.formValues['slotObj'] = slot;
  }

  onPatientTypeChange(fieldId: string, type: string) {
    this.formValues[fieldId] = type;
    // app-patient-selector-field owns family-member loading/selection itself
    // and reports the resolved selection via (familyMemberSelected).
  }

  onFamilyMemberSelected(selection: FamilyMemberSelection) {
    this.formValues['familyMemberId'] = selection.familyMemberId;
    this.formValues['familyName'] = selection.familyName;
    this.formValues['familyPartnerId'] = selection.familyPartnerId;
  }

  validationError: string | null = null;

  isSearchTargetField(fieldId: string): boolean {
    return !!this.fields.find((f) => f.id === fieldId)?.searchable;
  }

  isFieldInvalid(field: any): boolean {
    return !!this.validationError && this.isFieldMissing(field);
  }

  private isFieldMissing(field: any): boolean {
    return !!field.required && !this.hasValue(this.formValues[field.id]);
  }

  onInputChange(fieldId: string) {
    if (this.validationError) {
      this.validationError = null;
    }
  }

  onLocationValueChange(fieldId: string, value: string) {
    this.formValues[fieldId] = value;
    this.onInputChange(fieldId);
  }

  onLocationCoordinatesChange(coords: { lat: number | null; lng: number | null }) {
    this.formValues['locationLat'] = coords.lat;
    this.formValues['locationLng'] = coords.lng;
  }

  onAutocompleteFieldChange(fieldId: string, value: string | number) {
    this.formValues[fieldId] = value;
    this.onInputChange(fieldId);
  }

  canSubmit(): boolean {
    if (this.isStale) return false;
    if (this.fields.some((field) => this.isFieldMissing(field))) {
      return false;
    }
    if (this.hasFieldType('time_slots') && !this.formValues['timeSlotId']) {
      return false;
    }
    if (this.formValues['patientType'] === 'Family Member' && !this.formValues['familyMemberId']) {
      return false;
    }
    return true;
  }


  submitForm() {
    this.validationError = null;

    const missingRequired = this.fields.find((field) => this.isFieldMissing(field));
    if (missingRequired) {
      this.validationError = `Please complete: ${missingRequired.label}.`;
      return;
    }

    const searchableFields = this.fields.filter((field) => field.searchable);
    const isSearchForm = (this.formType && this.formType.includes('search')) || this.submitStep === 'search_results';
    if (isSearchForm && searchableFields.length > 0 && !searchableFields.some((field) => this.hasValue(this.formValues[field.id]))) {
      this.validationError = this.emptyQueryError || 'Please enter at least one search criterion.';
      return;
    }

    if (!this.canSubmit()) return;
    this.onSubmit.emit(this.formValues);
  }

  private hasValue(value: any): boolean {
    if (value === null || value === undefined) return false;
    return typeof value === 'string' ? value.trim().length > 0 : true;
  }

  goBack() {
    this.onBack.emit();
  }

  cancelFlow() {
    this.onCancel.emit();
  }
}
