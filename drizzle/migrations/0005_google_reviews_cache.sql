CREATE TABLE public.google_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  google_review_id text NOT NULL UNIQUE,
  reviewer_name text NOT NULL,
  rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text,
  reply text,
  reviewed_at timestamptz NOT NULL,
  review_updated_at timestamptz,
  synced_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX google_reviews_reviewed_at_idx ON public.google_reviews (reviewed_at DESC, id);
GRANT SELECT ON public.google_reviews TO anon, authenticated;
GRANT ALL ON public.google_reviews TO service_role;
ALTER TABLE public.google_reviews ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read Google reviews" ON public.google_reviews
  FOR SELECT TO anon, authenticated USING (true);

CREATE TABLE public.google_review_summary (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  average_rating numeric(2,1) NOT NULL CHECK (average_rating BETWEEN 1 AND 5),
  review_count integer NOT NULL CHECK (review_count >= 0),
  synced_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.google_review_summary TO anon, authenticated;
GRANT ALL ON public.google_review_summary TO service_role;
ALTER TABLE public.google_review_summary ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read the Google review summary" ON public.google_review_summary
  FOR SELECT TO anon, authenticated USING (true);