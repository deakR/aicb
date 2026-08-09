interface WizardPageLike {
  step?: string;
  blocks?: Array<{ type?: string }>;
}

/** True when a journey page represents a finished flow (success, pending payment, cancelled, or errored). */
export function isTerminalWizardStep(page: WizardPageLike | undefined): boolean {
  if (!page) return false;
  // An "error" step with a confirmation block (Try Again / Cancel) isn't a
  // dead end — the user can still act, so it shouldn't lock as "Completed".
  if (page.step === 'error' && page.blocks?.some((b) => b?.type === 'confirmation')) {
    return false;
  }
  return (
    page.step === 'success' ||
    page.step === 'pending_payment' ||
    page.step === 'cancelled' ||
    page.step === 'error' ||
    !!page.blocks?.some((b) => b?.type === 'success_receipt')
  );
}

const WARNING_TEXT_MARKERS = [
  '<amber>',
  'no doctors found',
  'no medicines found',
  'no lab tests found',
  'no vaccines found',
];

/** True when bot message text should render with the amber "warning" style. */
export function isWarningText(text: string | null | undefined): boolean {
  const lower = (text || '').toLowerCase();
  return WARNING_TEXT_MARKERS.some((marker) => lower.includes(marker));
}
