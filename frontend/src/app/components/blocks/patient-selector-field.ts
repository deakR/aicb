import { Component, Input, Output, EventEmitter, OnChanges, SimpleChanges, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../services/auth.service';

export interface FamilyMemberSelection {
  familyMemberId: number | null;
  familyName: string | null;
  familyPartnerId: number | null;
}

@Component({
  selector: 'app-patient-selector-field',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="flex flex-col gap-2 w-full">
      <div class="flex gap-1.5 bg-slate-100 dark:bg-slate-900/90 p-1.5 rounded-xl w-full border border-slate-200/60 dark:border-slate-800">
        <button
          type="button"
          [disabled]="isStale"
          (click)="selectPatientType('Myself')"
          class="flex-1 py-2 text-xs font-bold rounded-lg border cursor-pointer transition-all disabled:cursor-not-allowed"
          [class.bg-brand-cyan/15]="value === 'Myself'"
          [class.text-brand-cyan]="value === 'Myself'"
          [class.dark:text-cyan-300]="value === 'Myself'"
          [class.border-brand-cyan/60]="value === 'Myself'"
          [class.shadow-2xs]="value === 'Myself'"
          [class.bg-transparent]="value !== 'Myself'"
          [class.border-transparent]="value !== 'Myself'"
          [class.text-slate-600]="value !== 'Myself'"
          [class.dark:text-slate-400]="value !== 'Myself'"
        >
          Myself
        </button>
        <button
          type="button"
          [disabled]="isStale"
          (click)="selectPatientType('Family Member')"
          class="flex-1 py-2 text-xs font-bold rounded-lg border cursor-pointer transition-all disabled:cursor-not-allowed"
          [class.bg-brand-cyan/15]="value === 'Family Member'"
          [class.text-brand-cyan]="value === 'Family Member'"
          [class.dark:text-cyan-300]="value === 'Family Member'"
          [class.border-brand-cyan/60]="value === 'Family Member'"
          [class.shadow-2xs]="value === 'Family Member'"
          [class.bg-transparent]="value !== 'Family Member'"
          [class.border-transparent]="value !== 'Family Member'"
          [class.text-slate-600]="value !== 'Family Member'"
          [class.dark:text-slate-400]="value !== 'Family Member'"
        >
          Family Member
        </button>
      </div>

      <div *ngIf="value === 'Family Member'" class="animate-fade-in-up w-full">
        <div *ngIf="familyLoading" class="text-xs text-slate-400 py-1">
          Loading family members...
        </div>
        <div *ngIf="!familyLoading && familyMembers.length === 0" class="text-xs text-slate-500 py-1">
          No family members found.
        </div>
        <select
          *ngIf="!familyLoading && familyMembers.length > 0"
          [disabled]="isStale"
          [(ngModel)]="selectedFamilyMemberId"
          (change)="onFamilyMemberSelect()"
          class="w-full px-3.5 py-2.5 text-xs sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-brand-cyan box-border disabled:cursor-not-allowed"
        >
          <option value="">Select a family member</option>
          <option *ngFor="let m of familyMembers" [value]="m.id">
            {{ m.name }} ({{ m.relation }})
          </option>
        </select>
        <div *ngIf="!familyLoading && familyMembers.length > 0 && !selectedFamilyMemberId" class="text-xs text-amber-600 dark:text-amber-300 mt-1">
          Choose who this booking is for before continuing.
        </div>
        <div *ngIf="!familyLoading && selectedFamilyMemberId && selectedFamilyName" class="text-xs text-brand-cyan mt-1">
          Booking for {{ selectedFamilyName }}
        </div>
      </div>
    </div>
  `,
})
export class PatientSelectorFieldComponent implements OnChanges {
  private readonly authService = inject(AuthService);
  private readonly cdr = inject(ChangeDetectorRef);

  @Input() value: string | null = null;
  @Input() sessionId: string = '';
  @Input() isStale: boolean = false;
  /** Carried-over familyMemberId (e.g. from an earlier step's flowState) to restore on load. */
  @Input() familyMemberId: number | null = null;
  @Output() patientTypeChange = new EventEmitter<string>();
  @Output() familyMemberSelected = new EventEmitter<FamilyMemberSelection>();

  familyMembers: any[] = [];
  selectedFamilyMemberId = '';
  familyLoading = false;
  selectedFamilyName: string | null = null;

  ngOnChanges(changes: SimpleChanges) {
    if (changes['value'] && this.value === 'Family Member' && this.familyMembers.length === 0 && !this.familyLoading) {
      this.loadFamilyMembers();
    }
  }

  selectPatientType(type: string) {
    this.patientTypeChange.emit(type);
    if (type === 'Family Member') {
      this.loadFamilyMembers();
    } else {
      this.selectedFamilyMemberId = '';
      this.selectedFamilyName = null;
      this.familyMemberSelected.emit({ familyMemberId: null, familyName: null, familyPartnerId: null });
    }
  }

  async loadFamilyMembers() {
    this.familyLoading = true;
    try {
      this.familyMembers = await this.authService.getFamilyMembers(this.sessionId);
      if (this.familyMemberId) {
        this.selectedFamilyMemberId = String(this.familyMemberId);
        this.onFamilyMemberSelect();
      }
    } catch {
      this.familyMembers = [];
    } finally {
      this.familyLoading = false;
      this.cdr.detectChanges();
    }
  }

  onFamilyMemberSelect() {
    const id = parseInt(this.selectedFamilyMemberId, 10);
    const member = this.familyMembers.find((m) => Number(m.id) === id);
    if (member) {
      this.selectedFamilyName = member.name;
      this.familyMemberSelected.emit({
        familyMemberId: Number(member.id),
        familyName: member.name,
        familyPartnerId: member.partnerId != null ? Number(member.partnerId) : null,
      });
    } else {
      this.selectedFamilyName = null;
      this.familyMemberSelected.emit({ familyMemberId: null, familyName: null, familyPartnerId: null });
    }
  }
}
