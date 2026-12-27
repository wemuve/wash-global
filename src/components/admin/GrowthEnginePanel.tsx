import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Send } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';

const STATUS_LABELS: Record<string, string> = {
  pending: 'Waiting',
  processing: 'Sending',
  sent: 'Sent to Mautic',
  failed: 'Failed',
  skipped: 'Skipped (no phone)',
};

const countEvents = async (status: string) => {
  const { count, error } = await supabase.from('marketing_events').select('id', { count: 'exact', head: true }).eq('sync_status', status);
  if (error) throw error;
  return count ?? 0;
};

export default function GrowthEnginePanel() {
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState('');

  const connection = useQuery({
    queryKey: ['growth-engine', 'connection'],
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke('mautic-sync', { body: { action: 'status' } });
      if (error) throw error;
      return Boolean(data?.configured);
    },
  });

  const summary = useQuery({
    queryKey: ['growth-engine', 'summary'],
    queryFn: async () => {
      const [pending, sent, failed, contacts] = await Promise.all([
        countEvents('pending'), countEvents('sent'), countEvents('failed'),
        supabase.from('marketing_contacts').select('id', { count: 'exact', head: true }),
      ]);
      if (contacts.error) throw contacts.error;
      return { pending, sent, failed, contacts: contacts.count ?? 0 };
    },
  });

  const events = useQuery({
    queryKey: ['growth-engine', 'events'],
    queryFn: async () => {
      const { data, error } = await supabase.from('marketing_events')
        .select('id, event_type, service_category, sync_status, attempts, last_error, occurred_at')
        .order('occurred_at', { ascending: false }).order('id').limit(25);
      if (error) throw error;
      return data;
    },
  });

  const contacts = useQuery({
    queryKey: ['growth-engine', 'contacts'],
    queryFn: async () => {
      const { data, error } = await supabase.from('marketing_contacts')
        .select('id, first_name, last_name, phone_e164, lifecycle_stage, email_marketing_ok, whatsapp_marketing_ok, opted_out_at, last_interaction_at')
        .order('last_interaction_at', { ascending: false }).order('id').limit(25);
      if (error) throw error;
      return data;
    },
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['growth-engine'] });

  const sendNow = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke('mautic-sync', { body: { action: 'run' } });
      if (error) throw error;
      return data as { configured: boolean; sent: number; retrying: number; failed: number };
    },
    onSuccess: (data) => {
      setNotice(data.configured
        ? `${data.sent} sent, ${data.retrying} will be retried, ${data.failed} failed.`
        : 'Mautic is not connected yet, so nothing was sent. Updates stay waiting.');
      refresh();
    },
    onError: () => setNotice('Could not send updates. Please try again.'),
  });

  const optOut = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('marketing_contacts').update({ opted_out_at: new Date().toISOString() }).eq('id', id);
      if (error) throw error;
    },
    onSuccess: refresh,
    onError: () => setNotice('Could not record the opt-out. Please try again.'),
  });

  const stat = (label: string, value: number | undefined) => (
    <div className="rounded-xl border border-border bg-card p-4">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="text-2xl font-bold text-foreground">{value ?? '–'}</p>
    </div>
  );

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="tracking-normal">Growth Engine</h2>
          <p className="mt-2 text-muted-foreground" data-testid="mautic-connection">
            {connection.isLoading ? 'Checking Mautic connection…'
              : connection.isError ? 'Could not check the Mautic connection.'
              : connection.data ? 'Mautic is connected.'
              : 'Mautic is not connected yet. Enquiries and bookings are recorded here and wait until it is.'}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={refresh}><RefreshCw className="mr-2 h-4 w-4" />Refresh</Button>
          <Button onClick={() => sendNow.mutate()} disabled={sendNow.isPending}>
            <Send className="mr-2 h-4 w-4" />{sendNow.isPending ? 'Sending…' : 'Send waiting updates'}
          </Button>
        </div>
      </div>
      {notice && <p role="status" className="text-sm text-secondary">{notice}</p>}
      {summary.isError && <p role="alert" className="text-sm text-destructive">Could not load the summary.</p>}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {stat('Marketing contacts', summary.data?.contacts)}
        {stat('Updates waiting', summary.data?.pending)}
        {stat('Updates sent', summary.data?.sent)}
        {stat('Updates failed', summary.data?.failed)}
      </div>

      <section>
        <h3 className="mb-3 tracking-normal">Latest updates</h3>
        {events.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p>
          : events.isError ? <p role="alert" className="text-sm text-destructive">Could not load updates.</p>
          : !events.data?.length ? <p className="text-sm text-muted-foreground">No updates recorded yet.</p>
          : (
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-sm">
                <thead className="bg-muted text-left"><tr><th className="p-3">When</th><th className="p-3">Event</th><th className="p-3">Service</th><th className="p-3">Status</th><th className="p-3">Note</th></tr></thead>
                <tbody>
                  {events.data.map((e) => (
                    <tr key={e.id} className="border-t border-border">
                      <td className="p-3 whitespace-nowrap">{new Date(e.occurred_at).toLocaleString('en-GB', { timeZone: 'Africa/Lusaka' })}</td>
                      <td className="p-3">{e.event_type}</td>
                      <td className="p-3">{e.service_category || '–'}</td>
                      <td className="p-3">{STATUS_LABELS[e.sync_status] || e.sync_status}{e.attempts > 0 ? ` (${e.attempts} tries)` : ''}</td>
                      <td className="p-3 text-muted-foreground">{e.last_error || '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </section>

      <section>
        <h3 className="mb-3 tracking-normal">Latest contacts and permissions</h3>
        {contacts.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p>
          : contacts.isError ? <p role="alert" className="text-sm text-destructive">Could not load contacts.</p>
          : !contacts.data?.length ? <p className="text-sm text-muted-foreground">No contacts yet.</p>
          : (
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-sm">
                <thead className="bg-muted text-left"><tr><th className="p-3">Name</th><th className="p-3">Phone</th><th className="p-3">Stage</th><th className="p-3">WhatsApp offers</th><th className="p-3">Email offers</th><th className="p-3" /></tr></thead>
                <tbody>
                  {contacts.data.map((c) => (
                    <tr key={c.id} className="border-t border-border">
                      <td className="p-3">{[c.first_name, c.last_name].filter(Boolean).join(' ') || '–'}</td>
                      <td className="p-3 whitespace-nowrap">{c.phone_e164}</td>
                      <td className="p-3 capitalize">{c.lifecycle_stage}</td>
                      <td className="p-3">{c.whatsapp_marketing_ok ? 'Yes' : 'No'}</td>
                      <td className="p-3">{c.email_marketing_ok ? 'Yes' : 'No'}</td>
                      <td className="p-3 text-right">
                        {c.opted_out_at ? <span className="text-muted-foreground">Opted out</span> : (
                          <Button variant="outline" size="sm" disabled={optOut.isPending} onClick={() => optOut.mutate(c.id)}>Record opt-out</Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </section>
    </div>
  );
}
