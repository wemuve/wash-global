import React from 'react';
import type { MarketingConsentChoice } from '@/lib/marketingConsent';

interface MarketingConsentProps {
  value: MarketingConsentChoice;
  onChange: (value: MarketingConsentChoice) => void;
  /** Hide the email box on forms that do not ask for an email address. */
  showEmail?: boolean;
}

/** Optional, unticked by default. Wording changes need a new MARKETING_CONSENT_VERSION. */
const MarketingConsent: React.FC<MarketingConsentProps> = ({ value, onChange, showEmail = true }) => (
  <fieldset className="space-y-2 text-sm text-muted-foreground">
    <legend className="mb-2 text-sm font-medium text-foreground">Keep in touch (optional)</legend>
    <label className="flex items-start gap-3 cursor-pointer">
      <input
        type="checkbox"
        checked={value.whatsapp}
        onChange={(e) => onChange({ ...value, whatsapp: e.target.checked })}
        className="mt-1 h-4 w-4 accent-[hsl(var(--primary))]"
      />
      <span>Send me WeWash offers and service reminders on WhatsApp</span>
    </label>
    {showEmail && (
      <label className="flex items-start gap-3 cursor-pointer">
        <input
          type="checkbox"
          checked={value.email}
          onChange={(e) => onChange({ ...value, email: e.target.checked })}
          className="mt-1 h-4 w-4 accent-[hsl(var(--primary))]"
        />
        <span>Send me WeWash offers and service reminders by email</span>
      </label>
    )}
    <p className="text-xs">You can ask us to stop at any time. We still contact you about this request either way.</p>
  </fieldset>
);

export default MarketingConsent;
