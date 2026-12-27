// Mautic REST client and sync rules. Pure fetch code with no Deno imports so the
// project's tests can exercise it. Credentials only ever travel in request headers
// or the token request body; they are never placed in thrown errors or logs.

export interface MauticConfig {
  baseUrl: string;
  clientId?: string;
  clientSecret?: string;
  username?: string;
  password?: string;
}

export interface MarketingContact {
  id: string;
  phone_e164: string;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  company_name: string | null;
  customer_type: string | null;
  service_interests: string[] | null;
  lead_source: string | null;
  email_marketing_ok: boolean;
  whatsapp_marketing_ok: boolean;
  opted_out_at: string | null;
  mautic_contact_id: number | null;
}

export interface MarketingEvent {
  id: string;
  event_type: string;
  reference_type: string | null;
  reference_id: string | null;
  service_category: string | null;
  status_value: string | null;
  occurred_at: string;
  attempts: number;
}

export const MAX_SYNC_ATTEMPTS = 8;

export class MauticError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = 'MauticError';
  }
}

/** Reads the connection settings; null means Mautic is not connected yet. */
export function readMauticConfig(get: (key: string) => string | undefined): MauticConfig | null {
  const baseUrl = (get('MAUTIC_BASE_URL') || '').trim().replace(/\/+$/, '');
  if (!/^https:\/\/[^\s/]+/i.test(baseUrl)) return null;
  const clientId = get('MAUTIC_CLIENT_ID')?.trim();
  const clientSecret = get('MAUTIC_CLIENT_SECRET')?.trim();
  const username = get('MAUTIC_USERNAME')?.trim();
  const password = get('MAUTIC_PASSWORD');
  if (clientId && clientSecret) return { baseUrl, clientId, clientSecret };
  if (username && password) return { baseUrl, username, password };
  return null;
}

/** Minutes to wait before the next try: 5, 10, 20 … capped at one day. */
export function retryDelayMinutes(attempts: number): number {
  return Math.min(5 * 2 ** Math.max(0, attempts - 1), 24 * 60);
}

export const slug = (value: string) =>
  value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

/** Tags describe the contact and the event; a leading "-" asks Mautic to remove a tag. */
export function tagsFor(contact: MarketingContact, event: MarketingEvent): string[] {
  const tags = ['wewash', `event-${slug(event.event_type)}`];
  if (contact.customer_type) tags.push(`type-${slug(contact.customer_type)}`);
  if (contact.lead_source) tags.push(`source-${slug(contact.lead_source)}`);
  for (const service of contact.service_interests || []) {
    const s = slug(service);
    if (s) tags.push(`service-${s}`);
  }
  const optedOut = Boolean(contact.opted_out_at);
  tags.push(contact.email_marketing_ok && !optedOut ? 'consent-email' : '-consent-email');
  tags.push(contact.whatsapp_marketing_ok && !optedOut ? 'consent-whatsapp' : '-consent-whatsapp');
  return [...new Set(tags)];
}

export function buildContactPayload(contact: MarketingContact, event: MarketingEvent): Record<string, unknown> {
  const payload: Record<string, unknown> = { mobile: contact.phone_e164, tags: tagsFor(contact, event) };
  if (contact.first_name) payload.firstname = contact.first_name;
  if (contact.last_name) payload.lastname = contact.last_name;
  if (contact.email) payload.email = contact.email;
  if (contact.company_name) payload.company = contact.company_name;
  return payload;
}

export function eventNote(event: MarketingEvent): string {
  const parts = [`WeWash website: ${event.event_type}`, `at ${event.occurred_at}`];
  if (event.service_category) parts.push(`service: ${event.service_category}`);
  if (event.status_value) parts.push(`status: ${event.status_value}`);
  if (event.reference_type && event.reference_id) parts.push(`${event.reference_type} ref: ${event.reference_id}`);
  parts.push(`event id: ${event.id}`);
  return parts.join(' | ');
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export function createMauticClient(config: MauticConfig, fetchImpl: FetchLike = fetch) {
  let token: { value: string; expiresAt: number } | null = null;

  const authorization = async (): Promise<string> => {
    if (config.username && config.password) return `Basic ${btoa(`${config.username}:${config.password}`)}`;
    if (token && token.expiresAt > Date.now() + 30_000) return `Bearer ${token.value}`;
    const response = await fetchImpl(`${config.baseUrl}/oauth/v2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: config.clientId || '',
        client_secret: config.clientSecret || '',
      }).toString(),
      signal: AbortSignal.timeout(15_000),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.access_token) throw new MauticError(response.status, 'Mautic sign-in was refused');
    token = { value: data.access_token, expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000 };
    return `Bearer ${token.value}`;
  };

  const request = async (method: string, path: string, body?: unknown): Promise<any> => {
    const response = await fetchImpl(`${config.baseUrl}/api${path}`, {
      method,
      headers: { Authorization: await authorization(), Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      if (response.status === 401) token = null;
      const detail = typeof data?.errors?.[0]?.message === 'string' ? `: ${data.errors[0].message.slice(0, 160)}` : '';
      throw new MauticError(response.status, `Mautic answered ${response.status}${detail}`);
    }
    return data;
  };

  const firstId = (data: any): number | null => {
    const ids = Object.keys(data?.contacts || {});
    return ids.length ? Number(ids[0]) : null;
  };

  return {
    ping: () => request('GET', '/contacts?limit=1'),
    async findContact(contact: Pick<MarketingContact, 'email' | 'phone_e164'>): Promise<number | null> {
      if (contact.email) {
        const byEmail = firstId(await request('GET', `/contacts?limit=1&search=${encodeURIComponent(`email:${contact.email}`)}`));
        if (byEmail) return byEmail;
      }
      const where = `where[0][col]=mobile&where[0][expr]=eq&where[0][val]=${encodeURIComponent(contact.phone_e164)}`;
      return firstId(await request('GET', `/contacts?limit=1&${where}`));
    },
    async createContact(payload: Record<string, unknown>): Promise<number> {
      const id = Number((await request('POST', '/contacts/new', payload))?.contact?.id);
      if (!id) throw new MauticError(502, 'Mautic did not return a contact');
      return id;
    },
    editContact: (id: number, payload: Record<string, unknown>) => request('PATCH', `/contacts/${id}/edit`, payload),
    addNote: (id: number, text: string) => request('POST', '/notes/new', { lead: id, type: 'general', text }),
    addEmailDoNotContact: (id: number) => request('POST', `/contacts/${id}/dnc/email/add`, { reason: 1, comments: 'Opted out via WeWash' }),
  };
}

export type MauticClient = ReturnType<typeof createMauticClient>;

/**
 * Sends one business event: finds the contact before creating one (no duplicates),
 * updates it, and records the event as a note. Returns the Mautic contact id.
 */
export async function syncEvent(client: MauticClient, contact: MarketingContact, event: MarketingEvent): Promise<number> {
  const payload = buildContactPayload(contact, event);
  let id = contact.mautic_contact_id ?? (await client.findContact(contact));
  if (id) await client.editContact(id, payload);
  else id = await client.createContact(payload);
  await client.addNote(id, eventNote(event));
  if (event.event_type === 'customer.opted_out') await client.addEmailDoNotContact(id);
  return id;
}
