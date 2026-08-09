import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ObjectPickerBlockComponent } from './object-picker-block';
import { FillFormBlockComponent } from './fill-form-block';
import { ConfirmationBlockComponent } from './confirmation-block';
import { SuccessReceiptBlockComponent } from './success-receipt-block';
import { AuthRequiredBlockComponent } from './auth-required-block';
import { ChatBlock } from '../../models/chat-blocks';

@Component({
  selector: 'app-block-renderer',
  standalone: true,
  host: { class: 'block w-full' },
  imports: [
    CommonModule,
    ObjectPickerBlockComponent,
    FillFormBlockComponent,
    ConfirmationBlockComponent,
    SuccessReceiptBlockComponent,
    AuthRequiredBlockComponent,
  ],
  template: `
    <div class="flex flex-col gap-2.5 w-full my-1">
      <ng-container *ngFor="let block of blocks">
        <ng-container [ngSwitch]="block.type">
          <app-object-picker-block
            *ngSwitchCase="'object_picker'"
            [items]="block.items || []"
            [isStale]="isStale"
            [inWizard]="inWizard"
            (onSelect)="handleFlowEvent($event)"
            (onCancel)="handleCancel(block)"
          ></app-object-picker-block>

          <app-fill-form-block
            *ngSwitchCase="'fill_form'"
            [fields]="block.fields || []"
            [submitLabel]="block.submitLabel"
            [blockTitle]="block.blockTitle"
            [formType]="block.formType"
            [emptyQueryError]="block.emptyQueryError"
            [dataSource]="block.dataSource"
            [flowState]="flowState"
            [sessionId]="sessionId"
            [isStale]="isStale"
            [inWizard]="inWizard"
            [canGoBack]="!!block.canGoBack"
            (onSubmit)="handleFormSubmit(block, $event)"
            (onBack)="handleBack(block)"
            (onCancel)="handleCancel(block)"
            (onEdit)="handleEdit(block)"
          ></app-fill-form-block>

          <app-confirmation-block
            *ngSwitchCase="'confirmation'"
            [summary]="block.summary"
            [confirmLabel]="block.confirmLabel"
            [cancelLabel]="block.cancelLabel"
            [blockTitle]="block.blockTitle"
            [isStale]="isStale"
            [inWizard]="inWizard"
            (onConfirm)="handleConfirm(block)"
            (onCancel)="handleCancel(block)"
          ></app-confirmation-block>

          <app-success-receipt-block
            *ngSwitchCase="'success_receipt'"
            [receiptLines]="block.receiptLines"
            [actionLink]="block.actionLink"
            [statusLink]="block.statusLink"
            (statusCheck)="handleFlowEvent($event)"
            (onCancel)="handleCancel(block)"
          ></app-success-receipt-block>

          <app-auth-required-block
            *ngSwitchCase="'auth_required'"
            [authPrompt]="block.authPrompt"
            [authButtonLabel]="block.authButtonLabel"
            [isStale]="isStale"
            (onLogin)="onLogin.emit()"
          ></app-auth-required-block>
        </ng-container>
      </ng-container>
    </div>
  `,
})
export class BlockRendererComponent {
  @Input() blocks: ChatBlock[] = [];
  @Input() domain?: string;
  @Input() step?: string;
  @Input() flowState?: any;
  @Input() sessionId: string = '';
  @Input() isStale: boolean = false;
  @Input() inWizard: boolean = false;
  // `any`, not FlowEventPayload: this re-emits whatever object-picker's
  // onSelect / success-receipt's statusCheck forward (each item's own
  // opaque `payload` field), which isn't guaranteed to already be a full
  // flow_event — handleFlowEvent below checks and augments it defensively.
  // Every OTHER emit in this file constructs a fresh, fully-typed
  // FlowEventPayload literal and stays strictly typed.
  @Output() onFlowEvent = new EventEmitter<any>();
  @Output() onLogin = new EventEmitter<void>();

  handleFlowEvent(payload: any) {
    if (payload && payload.type === 'flow_event' && this.flowState) {
      payload = {
        ...payload,
        data: { ...this.flowState, ...(payload.data || {}) },
      };
    }
    this.onFlowEvent.emit(payload);
  }

  /** Form routing is declared by the backend manifest, never inferred in the UI. */
  handleFormSubmit(block: ChatBlock, formValues: Record<string, any>) {
    if (!block.submitStep) {
      console.error('[BlockRenderer] Manifest form is missing submitStep', block);
      return;
    }

    this.onFlowEvent.emit({
      type: 'flow_event',
      domain: this.resolveDomain(),
      step: block.submitStep,
      action: block.submitAction || 'submitted',
      data: { ...this.flowState, ...formValues },
    });
  }

  handleEdit(block: ChatBlock) {
    const isSelectionForm = String(block.formType || '').endsWith('_selection');
    this.onFlowEvent.emit({
      type: 'flow_event',
      domain: this.resolveDomain(),
      step: isSelectionForm ? 'search_results' : 'initial_search',
      action: isSelectionForm ? 'selected' : 'search',
      data: { ...this.flowState },
    });
  }

  handleConfirm(block: ChatBlock) {
    // Normally the confirmation response's own step (the manifest's
    // confirmationStep) is right. But GenericFlow always overwrites the step
    // to "error"/"success" after module.execute() runs, so an execution-error
    // retry (block.confirmStep) needs its own explicit step/action — `this.step`
    // would be "error" there, which nothing downstream recognizes.
    this.onFlowEvent.emit({
      type: 'flow_event',
      domain: this.resolveDomain(),
      step: block?.confirmStep || this.step || 'confirm_booking',
      action: block?.confirmAction || 'confirmed',
      data: { ...this.flowState },
    });
  }

  // the one Cancel behavior for every block type: return to a pre-filled search form, never a dead end
  handleCancel(block: ChatBlock) {
    this.onFlowEvent.emit({
      type: 'flow_event',
      domain: this.resolveDomain(block),
      step: block?.cancelStep || 'initial_search',
      action: block?.cancelAction || 'search',
      data: { ...this.flowState },
      resetsJourney: true,
    });
  }

  handleBack(block: ChatBlock) {
    // hardcoded since canGoBack's only caller (selection form) always goes back to the results picker
    this.onFlowEvent.emit({
      type: 'flow_event',
      domain: this.resolveDomain(block),
      step: 'search_results',
      action: 'back',
      data: { ...this.flowState },
    });
  }

  // the backend stamps `domain` onto every response, so this should never be empty — surface it
  // rather than guessing, which would silently route a new module's events to the wrong flow
  private resolveDomain(block?: ChatBlock): string {
    const domain = block?.cancelDomain || this.domain;
    if (!domain) {
      console.error('[BlockRenderer] Response is missing `domain`; the manifest must supply it.', block);
      return '';
    }
    return domain;
  }
}
