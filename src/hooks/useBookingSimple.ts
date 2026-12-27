import { useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { normalizeTime } from '@/lib/bookingOrder';
import type { Json } from '@/integrations/supabase/types';

export interface BookingData {
  // Service info - accepts either ID or name
  service_id?: string;
  serviceName?: string;
  package_id?: string;
  packageName?: string;
  // Customer info
  customer_name?: string;
  customerName?: string;
  customer_phone?: string;
  customerPhone?: string;
  customer_email?: string;
  customerEmail?: string;
  customer_address?: string;
  customerAddress?: string;
  // Schedule
  scheduled_date?: string;
  scheduledDate?: string;
  scheduled_time?: string;
  scheduledTime?: string;
  // Pricing
  total_amount?: number;
  totalAmount?: number;
  currency?: string;
  // Instructions
  special_instructions?: string;
  specialInstructions?: string;
  // Car detailing specific fields
  vehicle_make?: string;
  vehicle_model?: string;
  vehicle_year?: number;
  vehicle_color?: string;
  vehicle_type?: string;
  license_plate?: string;
  parking_details?: string;
  vehicle_notes?: string;
  water_available?: boolean;
  electricity_available?: boolean;
  /** Where the order came from: website, quote or dashboard. */
  source?: 'website' | 'quote' | 'dashboard';
}

export const useBookingSimple = () => {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { toast } = useToast();

  const createBooking = async (bookingData: BookingData) => {
    setIsLoading(true);
    setError(null);

    try {
      // Normalize field names (support both conventions)
      const customerName = (bookingData.customer_name || bookingData.customerName || '').trim();
      const customerPhone = (bookingData.customer_phone || bookingData.customerPhone || '').trim();
      const customerAddress = (bookingData.customer_address || bookingData.customerAddress || '').trim();
      const customerEmail = (bookingData.customer_email || bookingData.customerEmail || '').trim() || null;
      const scheduledDate = bookingData.scheduled_date || bookingData.scheduledDate || '';
      const scheduledTime = normalizeTime(bookingData.scheduled_time || bookingData.scheduledTime || '');
      
      // Validate required fields first
      if (!customerName || customerName.length < 2) {
        throw new Error('Please enter your full name');
      }
      if (!customerPhone || customerPhone.length < 9) {
        throw new Error('Please enter a valid phone number');
      }
      if (!customerAddress || customerAddress.length < 5) {
        throw new Error('Please enter your address');
      }
      if (!scheduledDate) {
        throw new Error('Please select a date');
      }
      if (!scheduledTime) {
        throw new Error('Please select a time');
      }
      
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const vehicle: Record<string, unknown> = {};
      const vehicleKeys = [
        'vehicle_make', 'vehicle_model', 'vehicle_year', 'vehicle_color', 'vehicle_type',
        'license_plate', 'parking_details', 'vehicle_notes', 'water_available', 'electricity_available',
      ] as const;
      for (const key of vehicleKeys) {
        const value = bookingData[key];
        if (value !== undefined && value !== '') vehicle[key] = value;
      }

      // The booking system checks the details, holds the chosen time and saves the booking in one step.
      const { data: placed, error: insertError } = await supabase.rpc('place_booking', {
        p_customer_name: customerName,
        p_customer_phone: customerPhone,
        p_customer_address: customerAddress,
        p_scheduled_date: scheduledDate,
        p_scheduled_time: scheduledTime,
        p_total_amount: bookingData.total_amount || bookingData.totalAmount || 0,
        p_customer_email: customerEmail ?? undefined,
        p_special_instructions: bookingData.special_instructions || bookingData.specialInstructions || undefined,
        p_service_id: bookingData.service_id && uuidRegex.test(bookingData.service_id) ? bookingData.service_id : undefined,
        p_package_id: bookingData.package_id && uuidRegex.test(bookingData.package_id) ? bookingData.package_id : undefined,
        p_source: bookingData.source || 'website',
        p_vehicle: vehicle as Json,
      });

      if (insertError) {
        throw new Error(insertError.message);
      }

      const data = placed as Record<string, any> | null;
      if (!data?.id) {
        throw new Error('No data returned from booking creation');
      }

      // Send notifications in parallel (WhatsApp admin + customer confirmation + Email)
      const notificationPromises = [];
      
      const notificationData = {
        customerName: data.customer_name,
        customerPhone: data.customer_phone,
        customerEmail: data.customer_email,
        service: bookingData.serviceName || 'Cleaning Service',
        package: bookingData.packageName || 'Standard',
        scheduledDate: data.scheduled_date,
        scheduledTime: data.scheduled_time,
        address: data.customer_address,
        totalAmount: data.total_amount,
      };
      
      // WhatsApp admin notification (new booking alert)
      notificationPromises.push(
        supabase.functions.invoke('send-whatsapp', {
          body: {
            type: 'booking',
            data: {
              ...notificationData,
              source: 'Website Booking',
            },
          },
        }).catch(err => console.warn('WhatsApp admin notification failed:', err))
      );
      
      // WhatsApp customer confirmation message
      notificationPromises.push(
        supabase.functions.invoke('send-whatsapp', {
          body: {
            type: 'confirmation',
            data: notificationData,
          },
        }).catch(err => console.warn('WhatsApp customer confirmation failed:', err))
      );
      
      // Email notification to booking@wewashglobal.com
      notificationPromises.push(
        supabase.functions.invoke('send-booking-email', {
          body: {
            customerName: data.customer_name,
            customerPhone: data.customer_phone,
            customerEmail: data.customer_email,
            service: bookingData.serviceName || 'Service',
            package: bookingData.packageName || 'Standard',
            scheduledDate: data.scheduled_date,
            scheduledTime: data.scheduled_time,
            address: data.customer_address,
            totalAmount: data.total_amount,
            currency: data.currency || 'ZMW',
            specialInstructions: data.special_instructions,
            vehicleInfo: data.vehicle_make ? {
              make: data.vehicle_make,
              model: data.vehicle_model,
              year: data.vehicle_year,
              color: data.vehicle_color,
              type: data.vehicle_type,
              licensePlate: data.license_plate,
            } : undefined,
          },
        }).catch(err => console.warn('Email notification failed:', err))
      );

      // Wait for all notifications (don't block on failures)
      await Promise.allSettled(notificationPromises);

      toast({
        title: "Your time is confirmed",
        description: `${data.scheduled_date} at ${data.scheduled_time}. We'll contact you to confirm the final price.`,
      });

      return { success: true, booking: data };

    } catch (error: any) {
      console.error('Booking creation failed:', error);
      const errorMessage = error.message || 'Failed to create booking';
      setError(errorMessage);
      
      toast({
        title: "Booking Failed",
        description: errorMessage,
        variant: "destructive",
      });

      return { success: false, error: errorMessage };
    } finally {
      setIsLoading(false);
    }
  };

  return {
    createBooking,
    isLoading,
    error,
    clearError: () => setError(null)
  };
};
