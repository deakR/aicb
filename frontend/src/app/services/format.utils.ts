/** Formats a Date as a local (not UTC) "YYYY-MM-DD" string. */
export function toYMD(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Formats an ISO-ish time string (or "HH:MM..." after a 'T') as "hh:mm am/pm". */
export function formatSlotTime(iso: string): string {
  if (!iso) return iso;
  try {
    const parts = iso.split('T');
    if (parts.length === 2) {
      const timeParts = parts[1].split(':');
      let hour = parseInt(timeParts[0], 10);
      const minute = timeParts[1] || '00';
      const ampm = hour >= 12 ? 'pm' : 'am';
      hour = hour % 12 || 12;
      const hourStr = String(hour).padStart(2, '0');
      return `${hourStr}:${minute} ${ampm}`;
    }
    return iso;
  } catch {
    return iso;
  }
}
