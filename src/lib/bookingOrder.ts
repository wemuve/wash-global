/**
 * Helpers for turning a price estimate into a booking order.
 * Slot availability itself is decided by the database (get_booking_availability / place_booking).
 */

export const MAX_BOOKING_DAYS_AHEAD = 60;

/** Fallback start times for forms that list times without checking a date. */
export const STANDARD_START_TIMES = [
  '07:00', '08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00',
];

/** Accepts "9:00", "09:00" or "09:00 AM" / "01:00 PM" and returns 24-hour "HH:MM", or '' when unreadable. */
export function normalizeTime(input: string): string {
  const match = /^\s*(\d{1,2}):(\d{2})\s*(am|pm)?\s*$/i.exec(input || '');
  if (!match) return '';
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const meridiem = match[3]?.toLowerCase();
  if (meridiem) {
    if (hour < 1 || hour > 12) return '';
    if (meridiem === 'pm' && hour !== 12) hour += 12;
    if (meridiem === 'am' && hour === 12) hour = 0;
  }
  if (hour > 23 || minute > 59) return '';
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/** Calendar date (YYYY-MM-DD) in Lusaka, offset by a number of days. */
export function lusakaDate(offsetDays = 0, now: Date = new Date()): string {
  const shifted = new Date(now.getTime() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lusaka' }).format(shifted);
}

export interface QuoteOrderDetails {
  condition?: string;
  serviceMode?: string;
  area?: string;
  notes?: string;
}

export interface QuoteOrderEstimate {
  serviceLabel: string;
  total: number;
  breakdown: { item: string; amount: number }[];
}

/** The note staff read on the booking: what the customer was quoted and why. */
export function buildQuoteOrderNotes(estimate: QuoteOrderEstimate, details: QuoteOrderDetails = {}): string {
  const lines = [
    `Ordered from the price estimator — starting estimate K${estimate.total} (final price to be confirmed by WeWash).`,
    `Service: ${estimate.serviceLabel}`,
    details.condition ? `Condition: ${details.condition}` : '',
    details.serviceMode ? `Service mode: ${details.serviceMode}` : '',
    details.area ? `Area: ${details.area}` : '',
    `Breakdown: ${estimate.breakdown.map((b) => `${b.item} K${b.amount}`).join('; ')}`,
    details.notes?.trim() ? `Customer notes: ${details.notes.trim()}` : '',
  ].filter(Boolean);
  return lines.join('\n').slice(0, 2000);
}

export function formatBookingDate(date: string): string {
  const parsed = new Date(`${date}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

/** Customer-initiated dispatch chat: WhatsApp opens a draft, never sends automatically. */
export function buildDispatchWhatsAppUrl(booking: {
  id: string;
  scheduled_date: string;
  scheduled_time: string;
}, serviceName?: string, packageName?: string): string {
  const message = [
    'Hello WeWash dispatch, I have placed a booking and would like to check the arrangements.',
    `Booking ID: ${booking.id}`,
    serviceName ? `Service: ${serviceName}` : '',
    packageName ? `Package: ${packageName}` : '',
    `Date: ${formatBookingDate(booking.scheduled_date)}`,
    `Time: ${booking.scheduled_time} (Lusaka time)`,
  ].filter(Boolean).join('\n');
  return `https://wa.me/260768671420?text=${encodeURIComponent(message)}`;
}
