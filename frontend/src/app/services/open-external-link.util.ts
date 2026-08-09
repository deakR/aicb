// Opens a URL in a new tab; falls back to postMessage if popups are blocked.
export function openExternalUrl(url: string): void {
  if (!url) return;

  let win: Window | null = null;
  try {
    win = window.open(url, '_blank');
  } catch (_err) {
    win = null;
  }

  if (win) {
    try {
      win.opener = null;
    } catch (_err) {
      /* ignore */
    }
    return;
  }

  console.warn('[Medvibes] Popup blocked for:', url, '— asking host frame to open it.');
  try {
    window.parent.postMessage({ source: 'medvibes-widget', type: 'MEDVIBES_OPEN_LINK', url }, '*');
  } catch (_err) {
    console.error('[Medvibes] Could not delegate link opening to host frame.', _err);
  }
}
