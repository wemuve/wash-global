import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { buildReviewSchema, fallbackRating, fallbackReviews, toDisplayReviews } from '@/data/customerReviews';

/** Google reviews kept up to date by the daily sync; falls back to the last known set. */
export const useGoogleReviews = () => {
  const { data } = useQuery({
    queryKey: ['google-reviews'],
    staleTime: 60 * 60 * 1000,
    queryFn: async () => {
      const [reviews, summary] = await Promise.all([
        supabase.from('google_reviews')
          .select('google_review_id, reviewer_name, rating, comment')
          .order('reviewed_at', { ascending: false }).order('id').limit(200),
        supabase.from('google_review_summary').select('average_rating, review_count').maybeSingle(),
      ]);
      if (reviews.error) throw reviews.error;
      if (summary.error) throw summary.error;
      if (!summary.data) return null;
      return {
        reviews: toDisplayReviews(reviews.data ?? []),
        rating: { ratingValue: Number(summary.data.average_rating), reviewCount: summary.data.review_count },
      };
    },
  });
  const reviews = data?.reviews ?? fallbackReviews;
  const rating = data?.rating ?? fallbackRating;
  return { reviews, rating, reviewSchema: buildReviewSchema(reviews) };
};
