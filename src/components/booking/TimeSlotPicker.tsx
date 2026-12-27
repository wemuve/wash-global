import React, { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';

interface TimeSlotPickerProps {
  date: string;
  value: string;
  onChange: (time: string) => void;
}

/** Shows the start times that are still free on a date, as held by the booking system. */
const TimeSlotPicker: React.FC<TimeSlotPickerProps> = ({ date, value, onChange }) => {
  const { data: slots, isLoading, isError, refetch } = useQuery({
    queryKey: ['booking-availability', date],
    enabled: Boolean(date),
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_booking_availability', { p_date: date });
      if (error) throw error;
      return data ?? [];
    },
  });

  // Drop a chosen time that is no longer free on the selected date.
  useEffect(() => {
    if (value && slots && !slots.some((s) => s.slot === value && s.available)) onChange('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slots, value]);

  if (!date) {
    return <p className="text-sm text-muted-foreground py-2">Choose a date to see the times we have free.</p>;
  }
  if (isLoading) {
    return (
      <p className="text-sm text-muted-foreground py-2 flex items-center gap-2">
        <Loader2 className="h-4 w-4 animate-spin" /> Checking free times…
      </p>
    );
  }
  if (isError || !slots) {
    return (
      <p className="text-sm text-destructive py-2">
        We couldn't load the free times.{' '}
        <button type="button" className="underline" onClick={() => refetch()}>Try again</button>
      </p>
    );
  }
  if (!slots.some((s) => s.available)) {
    return <p className="text-sm text-muted-foreground py-2">No times left on this day — please pick another date.</p>;
  }

  return (
    <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5" role="group" aria-label="Available start times">
      {slots.map((s) => (
        <button
          key={s.slot}
          type="button"
          disabled={!s.available}
          aria-pressed={value === s.slot}
          aria-label={s.available ? `${s.slot}` : `${s.slot} not available`}
          onClick={() => onChange(s.slot)}
          className={`py-2 rounded-lg text-xs font-medium transition-all ${
            value === s.slot
              ? 'bg-primary text-primary-foreground'
              : s.available
                ? 'bg-card border border-border hover:border-primary/40 text-foreground'
                : 'bg-muted text-muted-foreground/60 line-through cursor-not-allowed'
          }`}
        >
          {s.slot}
        </button>
      ))}
    </div>
  );
};

export default TimeSlotPicker;
