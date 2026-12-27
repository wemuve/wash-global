import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Calendar, Clock, Loader2, Mail, MapPin, Phone, User } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import TimeSlotPicker from '@/components/booking/TimeSlotPicker';
import MarketingConsent from '@/components/MarketingConsent';
import { NO_MARKETING_CONSENT, recordMarketingConsent } from '@/lib/marketingConsent';
import { useBookingSimple } from '@/hooks/useBookingSimple';
import { formatKwacha } from '@/lib/pricing';
import {
  MAX_BOOKING_DAYS_AHEAD,
  buildQuoteOrderNotes,
  formatBookingDate,
  lusakaDate,
  type QuoteOrderDetails,
  type QuoteOrderEstimate,
} from '@/lib/bookingOrder';

interface QuoteOrderFormProps {
  estimate: QuoteOrderEstimate;
  details: QuoteOrderDetails;
}

const QuoteOrderForm: React.FC<QuoteOrderFormProps> = ({ estimate, details }) => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { createBooking, isLoading } = useBookingSimple();
  const [form, setForm] = useState({ date: '', time: '', name: '', phone: '', email: '', address: '' });
  const [agreed, setAgreed] = useState(false);
  const [marketing, setMarketing] = useState(NO_MARKETING_CONSENT);

  const update = (key: keyof typeof form, value: string) => setForm((f) => ({ ...f, [key]: value }));

  const isValid = Boolean(
    form.date && form.time && form.name.trim().length >= 2 &&
    form.phone.replace(/\D/g, '').length >= 9 && form.address.trim().length >= 5 && agreed,
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValid) return;

    const result = await createBooking({
      serviceName: estimate.serviceLabel,
      customerName: form.name,
      customerPhone: form.phone,
      customerEmail: form.email || undefined,
      customerAddress: form.address,
      scheduledDate: form.date,
      scheduledTime: form.time,
      specialInstructions: buildQuoteOrderNotes(estimate, details),
      totalAmount: estimate.total,
      currency: 'ZMW',
      source: 'quote',
    });

    // Whether it succeeded or the time was taken, the free times have changed.
    queryClient.invalidateQueries({ queryKey: ['booking-availability'] });

    if (result.success) {
      void recordMarketingConsent(form.phone, marketing, 'quote_order');
      navigate('/booking-confirmation', {
        state: { booking: result.booking, serviceName: estimate.serviceLabel },
      });
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5 rounded-2xl border border-border bg-card p-5" aria-label="Place your order">
      <div>
        <h3 className="text-lg font-semibold text-foreground tracking-normal">Place your order</h3>
        <p className="text-sm text-muted-foreground mt-1">
          {estimate.serviceLabel} — from {formatKwacha(estimate.total)}. Pick a free time and it is held for you.
          Nothing is charged now.
        </p>
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <Label htmlFor="order-date" className="flex items-center gap-1.5 mb-1.5 text-sm">
            <Calendar className="h-3.5 w-3.5 text-primary" /> Date *
          </Label>
          <Input
            id="order-date"
            type="date"
            value={form.date}
            min={lusakaDate(0)}
            max={lusakaDate(MAX_BOOKING_DAYS_AHEAD)}
            onChange={(e) => setForm((f) => ({ ...f, date: e.target.value, time: '' }))}
            required
          />
        </div>
        <div>
          <Label className="flex items-center gap-1.5 mb-1.5 text-sm">
            <Clock className="h-3.5 w-3.5 text-primary" /> Start time *
          </Label>
          <TimeSlotPicker date={form.date} value={form.time} onChange={(t) => update('time', t)} />
        </div>
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <Label htmlFor="order-name" className="flex items-center gap-1.5 mb-1.5 text-sm">
            <User className="h-3.5 w-3.5 text-primary" /> Full name *
          </Label>
          <Input id="order-name" value={form.name} maxLength={100} onChange={(e) => update('name', e.target.value)} placeholder="John Mwale" required />
        </div>
        <div>
          <Label htmlFor="order-phone" className="flex items-center gap-1.5 mb-1.5 text-sm">
            <Phone className="h-3.5 w-3.5 text-primary" /> Phone number *
          </Label>
          <Input id="order-phone" type="tel" value={form.phone} maxLength={20} onChange={(e) => update('phone', e.target.value)} placeholder="+260 97X XXX XXX" required />
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor="order-email" className="flex items-center gap-1.5 mb-1.5 text-sm">
            <Mail className="h-3.5 w-3.5 text-primary" /> Email (optional)
          </Label>
          <Input id="order-email" type="email" value={form.email} maxLength={255} onChange={(e) => update('email', e.target.value)} placeholder="john@example.com" />
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor="order-address" className="flex items-center gap-1.5 mb-1.5 text-sm">
            <MapPin className="h-3.5 w-3.5 text-primary" /> Service address *
          </Label>
          <Textarea id="order-address" value={form.address} maxLength={500} rows={2} onChange={(e) => update('address', e.target.value)} placeholder="Area, street name, house number" required />
        </div>
      </div>

      <label className="flex items-start gap-3 text-sm text-muted-foreground cursor-pointer">
        <input
          type="checkbox"
          checked={agreed}
          onChange={(e) => setAgreed(e.target.checked)}
          className="mt-1 h-4 w-4 accent-[hsl(var(--primary))]"
        />
        <span>
          I agree to WeWash's <Link to="/terms" className="text-secondary hover:underline">Terms of Service</Link> and{' '}
          <Link to="/privacy" className="text-secondary hover:underline">Privacy Policy</Link>. The price shown is a
          starting estimate; the final price is confirmed before work starts, and I pay after the service.
        </span>
      </label>

      <MarketingConsent value={marketing} onChange={setMarketing} />

      <Button type="submit" disabled={!isValid || isLoading} className="w-full btn-gold gap-2" size="lg">
        {isLoading ? (
          <><Loader2 className="h-5 w-5 animate-spin" /> Placing your order…</>
        ) : form.date && form.time ? (
          <>Place order for {formatBookingDate(form.date)}, {form.time} <ArrowRight className="h-5 w-5" /></>
        ) : (
          <>Place order <ArrowRight className="h-5 w-5" /></>
        )}
      </Button>
    </form>
  );
};

export default QuoteOrderForm;
