import { describe, expect, it } from 'bun:test';
import { buildDispatchWhatsAppUrl, buildQuoteOrderNotes, lusakaDate, normalizeTime } from '../src/lib/bookingOrder';
import { calculatePrice } from '../src/lib/pricing';

describe('booking order helpers', () => {
  it('opens the dispatch number with the full booking reference and encoded booking details', () => {
    const booking = { id: '12345678-1234-4567-8910-123456789012', scheduled_date: '2027-01-19', scheduled_time: '09:00' };
    const url = new URL(buildDispatchWhatsAppUrl(booking, 'Pools & repair', 'Clean + service'));
    expect(url.origin + url.pathname).toBe('https://wa.me/260768671420');
    const message = url.searchParams.get('text');
    expect(message).toContain(`Booking ID: ${booking.id}`);
    expect(message).toContain('Service: Pools & repair');
    expect(message).toContain('Package: Clean + service');
    expect(message).toContain('Date: Tuesday, 19 January 2027');
    expect(message).toContain('Time: 09:00 (Lusaka time)');
    const withoutPackage = new URL(buildDispatchWhatsAppUrl(booking, 'General cleaning')).searchParams.get('text');
    expect(withoutPackage).not.toContain('Package:');
    expect(withoutPackage).not.toContain('undefined');
  });

  it('normalises every time format the booking forms send to 24-hour HH:MM', () => {
    expect(normalizeTime('09:00')).toBe('09:00');
    expect(normalizeTime('9:00')).toBe('09:00');
    expect(normalizeTime('08:00 AM')).toBe('08:00');
    expect(normalizeTime('01:00 PM')).toBe('13:00');
    expect(normalizeTime('12:00 PM')).toBe('12:00');
    expect(normalizeTime('12:00 AM')).toBe('00:00');
    expect(normalizeTime('25:00')).toBe('');
    expect(normalizeTime('morning')).toBe('');
  });

  it('uses the Lusaka calendar day, not UTC', () => {
    // 23:30 UTC on 4 Jan is already 01:30 on 5 Jan in Lusaka (UTC+2).
    const lateUtc = new Date('2027-01-04T23:30:00Z');
    expect(lusakaDate(0, lateUtc)).toBe('2027-01-05');
    expect(lusakaDate(60, lateUtc)).toBe('2027-03-06');
  });

  it('carries the quoted estimate and its breakdown into the order note', () => {
    const estimate = calculatePrice({ serviceId: 'general-cleaning', sizeId: '1-bed', addOnIds: [], serviceMode: 'mobile' });
    const note = buildQuoteOrderNotes(estimate, { condition: 'Moderate dirt', notes: '  Gate code 1234 ' });
    expect(note).toContain(`starting estimate K${estimate.total}`);
    expect(note).toContain(`Service: ${estimate.serviceLabel}`);
    expect(note).toContain('Condition: Moderate dirt');
    expect(note).toContain('Customer notes: Gate code 1234');
    expect(note).toContain('K550');
    expect(note.length).toBeLessThanOrEqual(2000);
  });
});
