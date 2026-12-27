import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3';
import {
  MAX_SYNC_ATTEMPTS, createMauticClient, readMauticConfig, retryDelayMinutes, syncEvent,
  type MarketingContact, type MarketingEvent,
} from '../_shared/mautic.ts';

const respond = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const bodySchema = z.object({ action: z.enum(['status', 'test', 'run']) });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return respond({ error: 'Method not allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) return respond({ error: 'Service unavailable' }, 503);
  const db = createClient(url, key);

  // Staff only: this function can read customer contact details.
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return respond({ error: 'Sign in required' }, 401);
  const { data: { user }, error: authError } = await db.auth.getUser(token);
  if (authError || !user) return respond({ error: 'Sign in required' }, 401);
  const { data: roles } = await db.from('user_roles').select('role').eq('user_id', user.id).in('role', ['admin', 'manager']);
  if (!roles?.length) return respond({ error: 'Staff access required' }, 403);

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return respond({ error: 'Invalid request', fields: parsed.error.flatten().fieldErrors }, 400);

  const config = readMauticConfig((name) => Deno.env.get(name));
  if (parsed.data.action === 'status') return respond({ configured: Boolean(config) });
  // Not connected yet: nothing is sent and every update stays waiting.
  if (!config) return respond({ configured: false, processed: 0, sent: 0, retrying: 0, failed: 0 });

  const client = createMauticClient(config);

  if (parsed.data.action === 'test') {
    try {
      await client.ping();
      return respond({ configured: true, ok: true });
    } catch (error) {
      return respond({ configured: true, ok: false, error: error instanceof Error ? error.message : 'Connection failed' });
    }
  }

  const { data: events, error: claimError } = await db.rpc('marketing_claim_events', { p_limit: 20 });
  if (claimError) return respond({ error: 'Could not read waiting updates' }, 500);

  let sent = 0, retrying = 0, failed = 0, skipped = 0;
  for (const event of (events || []) as (MarketingEvent & { contact_id: string | null })[]) {
    const { data: contact } = event.contact_id
      ? await db.from('marketing_contacts').select('*').eq('id', event.contact_id).maybeSingle()
      : { data: null };
    if (!contact) {
      // No usable phone number was given, so there is nobody to update in Mautic.
      await db.from('marketing_events').update({ sync_status: 'skipped', locked_at: null, last_error: 'No contact for this event' }).eq('id', event.id);
      skipped++;
      continue;
    }
    try {
      const mauticId = await syncEvent(client, contact as MarketingContact, event);
      const now = new Date().toISOString();
      await db.from('marketing_contacts').update({ mautic_contact_id: mauticId, mautic_synced_at: now }).eq('id', contact.id);
      await db.from('marketing_events').update({ sync_status: 'sent', synced_at: now, locked_at: null, last_error: null, attempts: event.attempts + 1 }).eq('id', event.id);
      sent++;
    } catch (error) {
      const attempts = event.attempts + 1;
      const giveUp = attempts >= MAX_SYNC_ATTEMPTS;
      await db.from('marketing_events').update({
        sync_status: giveUp ? 'failed' : 'pending',
        attempts,
        locked_at: null,
        next_attempt_at: new Date(Date.now() + retryDelayMinutes(attempts) * 60_000).toISOString(),
        last_error: (error instanceof Error ? error.message : 'Unknown error').slice(0, 300),
      }).eq('id', event.id);
      if (giveUp) failed++; else retrying++;
    }
  }
  return respond({ configured: true, processed: (events || []).length, sent, retrying, failed, skipped });
});
