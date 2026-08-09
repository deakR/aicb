import { Component, Input, Output, EventEmitter, ChangeDetectorRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

@Component({
  selector: 'app-location-autocomplete-field',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="relative w-full">
      <input
        type="text"
        [ngModel]="value"
        (ngModelChange)="onInput($event)"
        [placeholder]="placeholder || 'Search for an address, area, or landmark'"
        [disabled]="isStale"
        autocomplete="off"
        class="w-full pl-3.5 pr-11 py-2.5 text-xs sm:text-sm rounded-xl border bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:outline-none transition-all box-border disabled:opacity-75"
        [class.border-rose-500]="isInvalid"
        [class.border-slate-200]="!isInvalid"
        [class.dark:border-slate-700]="!isInvalid"
        [class.focus:border-brand-cyan]="!isInvalid"
      />
      <button
        type="button"
        [disabled]="isStale || locationLoading"
        (click)="useCurrentLocation()"
        title="Use my current location"
        aria-label="Use my current location"
        class="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg text-brand-cyan hover:bg-brand-cyan/10 disabled:opacity-50 flex items-center justify-center border-none cursor-pointer"
      >
        <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="8"/></svg>
      </button>
      <div *ngIf="suggestions.length > 0" class="w-full mt-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-sm overflow-hidden">
        <button
          *ngFor="let suggestion of suggestions"
          type="button"
          (click)="selectSuggestion(suggestion)"
          class="w-full text-left px-3 py-2.5 text-xs text-slate-700 dark:text-slate-200 hover:bg-brand-cyan/10 border-b last:border-b-0 border-slate-100 dark:border-slate-700"
        >
          <span class="block font-semibold truncate">{{ suggestion.label }}</span>
          <span *ngIf="suggestion.type" class="block mt-0.5 text-[11px] text-slate-400 capitalize">{{ suggestion.type }}</span>
        </button>
      </div>
      <div *ngIf="searching" class="w-full mt-2 px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-500 shadow-sm">
        Searching locations…
      </div>
    </div>
  `,
})
export class LocationAutocompleteFieldComponent {
  private readonly cdr = inject(ChangeDetectorRef);

  @Input() value: string | null = null;
  @Input() placeholder?: string;
  @Input() isStale: boolean = false;
  @Input() isInvalid: boolean = false;
  @Output() valueChange = new EventEmitter<string>();
  @Output() coordinatesChange = new EventEmitter<{ lat: number | null; lng: number | null }>();
  @Output() locationError = new EventEmitter<string>();

  suggestions: any[] = [];
  searching = false;
  locationLoading = false;

  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  private searchRequest = 0;
  /** requestId already stops a stale response from overwriting state; this
   *  additionally cancels the stale request itself instead of letting it
   *  complete and be discarded. */
  private searchAbort: AbortController | null = null;

  onInput(text: string) {
    this.valueChange.emit(text);
    this.coordinatesChange.emit({ lat: null, lng: null });
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchAbort?.abort();
    const query = String(text || '').trim();
    this.suggestions = [];
    if (query.length < 3) return;

    this.searchTimer = setTimeout(async () => {
      const requestId = ++this.searchRequest;
      const controller = new AbortController();
      this.searchAbort = controller;
      this.searching = true;
      try {
        const response = await fetch(`/search/locations?q=${encodeURIComponent(query)}`, { signal: controller.signal });
        const data = await response.json();
        if (requestId === this.searchRequest) this.suggestions = data.results || [];
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        if (requestId === this.searchRequest) this.suggestions = [];
      } finally {
        if (requestId === this.searchRequest) {
          this.searching = false;
          this.cdr.detectChanges();
        }
      }
    }, 350);
  }

  selectSuggestion(suggestion: any) {
    this.valueChange.emit(suggestion.label);
    this.coordinatesChange.emit({ lat: suggestion.lat, lng: suggestion.lng });
    this.suggestions = [];
  }

  useCurrentLocation() {
    if (!navigator.geolocation || this.isStale) return;
    this.locationLoading = true;
    navigator.geolocation.getCurrentPosition(async (position) => {
      const lat = position.coords.latitude;
      const lng = position.coords.longitude;
      localStorage.setItem('mv_user_lat', String(lat));
      localStorage.setItem('mv_user_lng', String(lng));
      this.coordinatesChange.emit({ lat, lng });
      try {
        const response = await fetch(`/search/locations/reverse?lat=${lat}&lng=${lng}`);
        const data = await response.json();
        this.valueChange.emit(data.result?.label || `${lat.toFixed(6)}, ${lng.toFixed(6)}`);
      } catch {
        this.valueChange.emit(`${lat.toFixed(6)}, ${lng.toFixed(6)}`);
      } finally {
        this.locationLoading = false;
        this.cdr.detectChanges();
      }
    }, () => {
      this.locationLoading = false;
      this.locationError.emit('Location permission was not available. You can search for an address instead.');
      this.cdr.detectChanges();
    }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
  }
}
