import { describe, expect, it, vi } from 'bun:test';
import {
  MAX_SYNC_ATTEMPTS, buildContactPayload, createMauticClient, readMauticConfig, retryDelayMinutes, syncEvent, tagsFor,
  type MarketingContact, type MarketingEvent,
} from '../supabase/functions/_shared/mautic';

const contact: MarketingContact = {
  id: 'c1', phone_e164: '+260971234567', email: 'grace@example.com', first_name: 'Grace', last_name: 'Banda',
  company_name: null, customer_type: 'residential', service_interests: ['Deep Cleaning'], lead_source: 'contact_form',
  email_marketing_ok: false, whatsapp_marketing_ok: true, opted_out_at: null, mautic_contact_id: null,
};
const event: MarketingEvent = {
  id: 'e1', event_type: 'booking.confirmed', reference_type: 'booking', reference_id: 'b1',
  service_category: 'Deep Cleaning', status_value: 'confirmed', occurred_at: '2026-12-27T10:00:00Z', attempts: 0,
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const basic = { baseUrl: 'https://marketing.example.com', username: 'api', password: 's3cret-pass' };

describe('Mautic connection settings', () => {
  const env = (values: Record<string, string>) => (k: string) => values[k];
  it('is not connected until an address and a full set of credentials exist', () => {
    expect(readMauticConfig(env({}))).toBeNull();
    expect(readMauticConfig(env({ MAUTIC_BASE_URL: 'https://m.example.com' }))).toBeNull();
    expect(readMauticConfig(env({ MAUTIC_BASE_URL: 'https://m.example.com', MAUTIC_USERNAME: 'u' }))).toBeNull();
    expect(readMauticConfig(env({ MAUTIC_BASE_URL: 'http://m.example.com', MAUTIC_USERNAME: 'u', MAUTIC_PASSWORD: 'p' }))).toBeNull();
  });
  it('accepts either login style and trims the address', () => {
    expect(readMauticConfig(env({ MAUTIC_BASE_URL: 'https://m.example.com/', MAUTIC_USERNAME: 'u', MAUTIC_PASSWORD: 'p' })))
      .toEqual({ baseUrl: 'https://m.example.com', username: 'u', password: 'p' });
    expect(readMauticConfig(env({ MAUTIC_BASE_URL: 'https://m.example.com', MAUTIC_CLIENT_ID: 'id', MAUTIC_CLIENT_SECRET: 'sec' })))
      .toEqual({ baseUrl: 'https://m.example.com', clientId: 'id', clientSecret: 'sec' });
  });
});

describe('marketing permission tags', () => {
  it('only marks the channels the customer agreed to', () => {
    const tags = tagsFor(contact, event);
    expect(tags).toContain('consent-whatsapp');
    expect(tags).toContain('-consent-email');
    expect(tags).not.toContain('consent-email');
    expect(tags).toEqual(expect.arrayContaining(['wewash', 'event-booking-confirmed', 'type-residential', 'service-deep-cleaning', 'source-contact-form']));
  });
  it('removes every permission once the customer has opted out', () => {
    const tags = tagsFor({ ...contact, email_marketing_ok: true, opted_out_at: '2026-12-27T00:00:00Z' }, event);
    expect(tags).toEqual(expect.arrayContaining(['-consent-email', '-consent-whatsapp']));
    expect(tags).not.toContain('consent-whatsapp');
  });
  it('sends the phone in international form and leaves out blanks', () => {
    const payload = buildContactPayload({ ...contact, email: null }, event);
    expect(payload.mobile).toBe('+260971234567');
    expect(payload).not.toHaveProperty('email');
    expect(payload).not.toHaveProperty('company');
  });
});

describe('retry timing', () => {
  it('backs off 5, 10, 20 minutes and never waits more than a day', () => {
    expect([1, 2, 3].map(retryDelayMinutes)).toEqual([5, 10, 20]);
    expect(retryDelayMinutes(30)).toBe(1440);
    expect(MAX_SYNC_ATTEMPTS).toBe(8);
  });
});

describe('sending an event to Mautic', () => {
  it('creates the contact only when Mautic does not already have it', async () => {
    const calls: { url: string; method: string }[] = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method || 'GET' });
      if (url.includes('/contacts?')) return json({ total: 0, contacts: [] });
      if (url.endsWith('/contacts/new')) return json({ contact: { id: 42 } });
      return json({});
    });
    const id = await syncEvent(createMauticClient(basic, fetchMock), contact, event);
    expect(id).toBe(42);
    expect(calls.filter((c) => c.url.endsWith('/contacts/new'))).toHaveLength(1);
    expect(calls.some((c) => c.url.endsWith('/notes/new'))).toBe(true);
    const created = JSON.parse(String(fetchMock.mock.calls.find(([u]) => u.endsWith('/contacts/new'))![1]!.body));
    expect(created.mobile).toBe('+260971234567');
  });

  it('updates an existing contact instead of making a duplicate', async () => {
    const calls: string[] = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method || 'GET'} ${url}`);
      if (url.includes('search=')) return json({ total: 1, contacts: { '7': { id: 7 } } });
      return json({});
    });
    const id = await syncEvent(createMauticClient(basic, fetchMock), contact, event);
    expect(id).toBe(7);
    expect(calls.some((c) => c.endsWith('/contacts/new'))).toBe(false);
    expect(calls).toContain('PATCH https://marketing.example.com/api/contacts/7/edit');
  });

  it('skips the lookup when the Mautic contact is already known', async () => {
    const fetchMock = vi.fn(async () => json({}));
    await syncEvent(createMauticClient(basic, fetchMock), { ...contact, mautic_contact_id: 9 }, event);
    expect(fetchMock.mock.calls.map(([u]) => u)).toEqual([
      'https://marketing.example.com/api/contacts/9/edit',
      'https://marketing.example.com/api/notes/new',
    ]);
  });

  it('marks the contact do-not-contact for email on an opt-out', async () => {
    const fetchMock = vi.fn(async () => json({}));
    await syncEvent(createMauticClient(basic, fetchMock), { ...contact, mautic_contact_id: 9 }, { ...event, event_type: 'customer.opted_out' });
    expect(fetchMock.mock.calls.map(([u]) => u)).toContain('https://marketing.example.com/api/contacts/9/dnc/email/add');
  });

  it('reports a Mautic failure without leaking the password', async () => {
    const fetchMock = vi.fn(async () => json({ errors: [{ message: 'Server down' }] }, 500));
    const error = await syncEvent(createMauticClient(basic, fetchMock), contact, event).catch((e) => e);
    expect(error.message).toBe('Mautic answered 500: Server down');
    expect(error.message).not.toContain('s3cret-pass');
  });

  it('signs in with client credentials once and reuses the token', async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.endsWith('/oauth/v2/token') ? json({ access_token: 'tok', expires_in: 3600 }) : json({}));
    const client = createMauticClient({ baseUrl: 'https://marketing.example.com', clientId: 'id', clientSecret: 'sec' }, fetchMock);
    await client.ping();
    await client.ping();
    expect(fetchMock.mock.calls.filter(([u]) => u.endsWith('/oauth/v2/token'))).toHaveLength(1);
    expect((fetchMock.mock.calls[1][1] as RequestInit).headers).toMatchObject({ Authorization: 'Bearer tok' });
  });
});
