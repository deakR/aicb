import { Component, Input, Output, EventEmitter, OnChanges, SimpleChanges, ChangeDetectorRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { formatSlotTime } from '../../services/format.utils';

@Component({
  selector: 'app-time-slots-field',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="my-1 w-full">
      <div *ngIf="slotsLoading" class="grid grid-cols-3 sm:grid-cols-4 gap-1.5 w-full py-1">
        <div *ngFor="let i of [1,2,3,4,5,6]" class="h-9 rounded-lg bg-slate-200/80 dark:bg-slate-700/60 animate-pulse"></div>
      </div>

      <div *ngIf="slotsError" class="text-xs text-red-500 py-1.5 px-3 bg-red-50 dark:bg-red-950/40 rounded-xl border border-red-200 dark:border-red-800/60 flex items-center justify-between">
        <span>Failed to load time slots.</span>
        <button type="button" (click)="fetchSlots()" class="text-brand-cyan font-bold hover:underline bg-transparent border-none cursor-pointer text-xs">
          Retry ↺
        </button>
      </div>

      <div *ngIf="!slotsLoading && !slotsError && slotResults.length === 0" class="text-xs text-slate-500 py-2 italic text-center">
        No slots available for this date.
      </div>
      <div *ngIf="!slotsLoading && !slotsError && slotResults.length > 0" class="flex flex-col gap-2 w-full">
        <div class="grid grid-cols-3 sm:grid-cols-4 gap-1.5 w-full">
          <button
            *ngFor="let slot of displayedSlots"
            type="button"
            [disabled]="isStale"
            (click)="selectSlot(slot)"
            class="px-2.5 py-2 text-xs font-bold rounded-lg border transition-all cursor-pointer text-center truncate disabled:cursor-not-allowed"
            [class.bg-brand-cyan]="selectedSlot?.id === slot.id"
            [class.text-white]="selectedSlot?.id === slot.id"
            [class.border-brand-cyan]="selectedSlot?.id === slot.id"
            [class.bg-slate-50]="selectedSlot?.id !== slot.id"
            [class.dark:bg-slate-900]="selectedSlot?.id !== slot.id"
            [class.border-slate-200]="selectedSlot?.id !== slot.id"
            [class.dark:border-slate-700]="selectedSlot?.id !== slot.id"
            [class.text-slate-700]="selectedSlot?.id !== slot.id"
            [class.dark:text-slate-200]="selectedSlot?.id !== slot.id"
          >
            {{ formatSlotTime(slot.startTime) }}
          </button>
        </div>

        <button
          *ngIf="slotResults.length > visibleSlotLimit"
          type="button"
          [disabled]="isStale"
          (click)="showMoreSlots()"
          class="w-full py-2 text-xs font-bold text-brand-cyan bg-brand-cyan/10 hover:bg-brand-cyan/20 rounded-xl transition cursor-pointer border-none mt-1 disabled:cursor-not-allowed"
        >
          + Show 5 More Slots ({{ slotResults.length - visibleSlotLimit }} remaining)
        </button>
      </div>
    </div>
  `,
})
export class TimeSlotsFieldComponent implements OnChanges {
  private readonly cdr = inject(ChangeDetectorRef);

  @Input() dataSource?: any;
  @Input() flowState?: any;
  @Input() dateStr: string | null = null;
  @Input() consultationType: string | null = null;
  @Input() sessionId: string = '';
  @Input() isStale: boolean = false;
  @Output() slotSelected = new EventEmitter<any>();

  slotResults: any[] = [];
  selectedSlot: any = null;
  slotsLoading = false;
  slotsError = false;
  visibleSlotLimit = 5;

  /** Cancels the previous fetch whenever a newer one starts, so a slow
   *  response for a stale date can't land after and overwrite a newer
   *  selection (previously unguarded — see fetchSlots). */
  private activeRequest: AbortController | null = null;

  readonly formatSlotTime = formatSlotTime;

  get displayedSlots(): any[] {
    return this.slotResults.slice(0, this.visibleSlotLimit);
  }

  showMoreSlots() {
    this.visibleSlotLimit += 5;
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['dateStr'] || changes['dataSource'] || changes['consultationType']) {
      this.fetchSlots();
    }
  }

  async fetchSlots() {
    // A new fetch supersedes whatever's in flight — cancel it so its response
    // (if it lands after this one) can't overwrite fresher state.
    this.activeRequest?.abort();

    const doctorId =
      this.dataSource?.params?.doctorId ||
      this.flowState?.doctorId ||
      this.flowState?.doctorObj?.id;
    const dateStr = this.dateStr || '';

    if (!doctorId || !dateStr) {
      this.activeRequest = null;
      this.slotResults = [];
      return;
    }

    const controller = new AbortController();
    this.activeRequest = controller;

    this.slotsLoading = true;
    this.slotsError = false;
    this.selectedSlot = null;
    this.visibleSlotLimit = 5;
    const hospId =
      this.dataSource?.params?.hospitalId ||
      this.flowState?.hospitalId ||
      this.flowState?.doctorObj?.hospitalId ||
      this.flowState?.doctorObj?.companyId ||
      this.flowState?.doctorObj?.partnerId;
    const consultationType = this.consultationType || this.dataSource?.params?.consultationType || this.flowState?.consultationType || 'in-person';
    const vaccinationId = this.dataSource?.params?.vaccinationId || this.flowState?.vaccinationId || this.flowState?.vaccineObj?.id;
    const companyId = this.dataSource?.params?.companyId || this.flowState?.companyId || this.flowState?.doctorObj?.companyId;
    const isVaccinationSlot = this.dataSource?.params?.isVaccinationSlot || this.flowState?.isVaccinationSlot;

    const params = new URLSearchParams();
    if (hospId) params.set('hospitalId', String(hospId));
    params.set('consultationType', consultationType);
    params.set('isTeleConsultation', String(consultationType === 'video'));
    if (vaccinationId) params.set('vaccinationId', String(vaccinationId));
    if (companyId) params.set('companyId', String(companyId));
    if (isVaccinationSlot) params.set('isVaccinationSlot', 'true');

    try {
      const res = await fetch(`/search/slots/${doctorId}/${dateStr}?${params.toString()}`, {
        headers: { 'x-session-id': this.sessionId || 'anonymous' },
        signal: controller.signal,
      });
      const data = await res.json();
      this.slotResults = data.results || [];
    } catch (err: any) {
      if (err?.name === 'AbortError') return; // superseded by a newer request — leave its state alone
      this.slotResults = [];
      this.slotsError = true;
    } finally {
      // Only the most recent request is allowed to clear the loading state —
      // an aborted, superseded request's finally must not flip it back off
      // while the newer request is still running.
      if (this.activeRequest === controller) {
        this.slotsLoading = false;
        this.cdr.detectChanges();
      }
    }
  }

  selectSlot(slot: any) {
    this.selectedSlot = slot;
    this.slotSelected.emit(slot);
  }
}
