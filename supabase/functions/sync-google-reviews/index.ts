import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { authenticateCronRequest } from '../_shared/cron-auth.ts';
import {
  GOOGLE_REVIEWS_LOCATION, canRemoveMissing, summarize, toReviewRow,
  type GoogleApiReview, type ReviewRow,
} from '../_shared/google-reviews.ts';

const GATEWAY_URL = 'https://connector-gateway.lovable.dev/google_business_profile';
const MAX_PAGES = 40;

const respond = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return respond({ error: 'Method not allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const lovableKey = Deno.env.get('LOVABLE_API_KEY');
  const connectionKey = Deno.env.get('GOOGLE_BUSINESS_PROFILE_API_KEY');
  if (!url || !key) return respond({ error: 'Service unavailable' }, 503);
  const db = createClient(url, key);

  // Callers: the daily schedule, or a signed-in admin/manager refreshing by hand.
  if (authenticateCronRequest(req)) {
    const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
    if (!token) return respond({ error: 'Sign in required' }, 401);
    const { data: { user }, error: authError } = await db.auth.getUser(token);
    if (authError || !user) return respond({ error: 'Sign in required' }, 401);
    const { data: roles } = await db.from('user_roles').select('role').eq('user_id', user.id).in('role', ['admin', 'manager']);
    if (!roles?.length) return respond({ error: 'Staff access required' }, 403);
  }

  if (!lovableKey || !connectionKey) return respond({ error: 'Google Business Profile is not connected' }, 503);

  const rows: ReviewRow[] = [];
  let skipped = 0;
  let averageRating: number | undefined;
  let totalReviewCount: number | undefined;
  let pageToken: string | undefined;

  for (let page = 0; page < MAX_PAGES; page++) {
    const query = new URLSearchParams({ pageSize: '50' });
    if (pageToken) query.set('pageToken', pageToken);
    const response = await fetch(`${GATEWAY_URL}/my_business/v4/${GOOGLE_REVIEWS_LOCATION}/reviews?${query}`, {
      headers: { Authorization: `Bearer ${lovableKey}`, 'X-Connection-Api-Key': connectionKey },
    });
    if (!response.ok) {
      const details = (await response.text()).slice(0, 500);
      console.error(`Google reviews request failed [${response.status}]: ${details}`);
      return respond({ error: 'Google reviews request failed', status: response.status, details }, 502);
    }
    const data = await response.json();
    for (const review of (data.reviews ?? []) as GoogleApiReview[]) {
      const row = toReviewRow(review);
      if (row) rows.push(row); else skipped++;
    }
    if (typeof data.averageRating === 'number') averageRating = data.averageRating;
    if (typeof data.totalReviewCount === 'number') totalReviewCount = data.totalReviewCount;
    pageToken = data.nextPageToken;
    if (!pageToken) break;
  }
  const complete = !pageToken;

  // Nothing readable came back although Google says reviews exist: keep what the site already shows.
  // An empty answer only counts when Google itself says the listing has no reviews.
  if (!rows.length && !(complete && totalReviewCount === 0)) return respond({ error: 'Google returned no readable reviews' }, 502);

  const syncedAt = new Date().toISOString();
  if (rows.length) {
    const { error } = await db.from('google_reviews')
      .upsert(rows.map((row) => ({ ...row, synced_at: syncedAt })), { onConflict: 'google_review_id' });
    if (error) {
      console.error('Saving reviews failed:', error.message);
      return respond({ error: 'Could not save reviews' }, 500);
    }
  }

  let removed = 0;
  const everythingRead = complete && (canRemoveMissing(rows.length, skipped, totalReviewCount) || (rows.length === 0 && totalReviewCount === 0));
  if (everythingRead) {
    const { data: gone, error } = await db.from('google_reviews').delete().lt('synced_at', syncedAt).select('id');
    if (error) console.error('Removing deleted reviews failed:', error.message);
    removed = gone?.length ?? 0;
  }

  if (rows.length) {
    const summary = summarize(rows, averageRating, totalReviewCount);
    const { error } = await db.from('google_review_summary').upsert({ id: true, ...summary, synced_at: syncedAt });
    if (error) {
      console.error('Saving the rating failed:', error.message);
      return respond({ error: 'Could not save the rating' }, 500);
    }
    return respond({ ok: true, reviews: rows.length, removed, skipped, ...summary });
  }
  // Google now lists no reviews at all.
  await db.from('google_review_summary').delete().eq('id', true);
  return respond({ ok: true, reviews: 0, removed, skipped });
});
