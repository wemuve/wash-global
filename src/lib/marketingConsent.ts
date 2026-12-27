import { supabase } from '@/integrations/supabase/client';

/** Bump when the wording shown beside the permission boxes changes. */
export const MARKETING_CONSENT_VERSION = 'v1-2026-12';

export interface MarketingConsentChoice {
  email: boolean;
  whatsapp: boolean;
}

export const NO_MARKETING_CONSENT: MarketingConsentChoice = { email: false, whatsapp: false };

/**
 * Saves the visitor's marketing permission after their enquiry or booking was saved.
 * Never throws: a marketing hiccup must not undo or block the enquiry itself.
 */
export async function recordMarketingConsent(phone: string, choice: MarketingConsentChoice, source: string): Promise<boolean> {
  if (!choice.email && !choice.whatsapp) return false;
  try {
    const { data, error } = await supabase.rpc('record_marketing_consent', {
      p_phone: phone,
      p_email_ok: choice.email,
      p_whatsapp_ok: choice.whatsapp,
      p_source: source,
      p_version: MARKETING_CONSENT_VERSION,
    });
    return !error && data === true;
  } catch {
    return false;
  }
}
