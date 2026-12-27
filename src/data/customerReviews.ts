export type CustomerReview = {
  id: string;
  name: string;
  rating: number;
  text: string;
  initials: string;
};

export type StoredGoogleReview = {
  google_review_id: string;
  reviewer_name: string;
  rating: number;
  comment: string | null;
};

export const initialsFor = (name: string) => {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return 'G';
  const first = words[0][0];
  const last = words.length > 1 ? words[words.length - 1][0] : '';
  return (first + last).toUpperCase();
};

/** Cards need words to show; star-only ratings still count in the overall score. */
export const toDisplayReviews = (rows: StoredGoogleReview[]): CustomerReview[] =>
  rows
    .filter((row) => row.comment && row.comment.trim())
    .map((row) => ({
      id: row.google_review_id,
      name: row.reviewer_name,
      rating: row.rating,
      text: row.comment!.trim(),
      initials: initialsFor(row.reviewer_name),
    }));

// Shown only while the live Google reviews are loading or cannot be reached.
// Copied from the WeWash Google listing on 27 Dec 2026.
export const fallbackReviews: CustomerReview[] = [
  { id: 'fallback-1', name: 'Misozi Mutalama', rating: 5, text: 'Arrived on time and cleaned the pool to perfection', initials: 'MM' },
  { id: 'fallback-2', name: 'Wamulume Mubita', rating: 5, text: 'It was really a thorough equipment analysis and cleaning.', initials: 'WM' },
  { id: 'fallback-3', name: 'Sompwe L. Chanda', rating: 5, text: 'Great team to work with, consistently a good standard of work', initials: 'SC' },
  { id: 'fallback-4', name: 'Clive Simachela', rating: 4, text: 'Good cleaning services impressed with the work', initials: 'CS' },
];

export const fallbackRating = {
  ratingValue: 4.8,
  reviewCount: 4,
};

export const buildReviewSchema = (reviews: CustomerReview[]) =>
  reviews.slice(0, 10).map((review) => ({
    '@type': 'Review',
    author: { '@type': 'Person', name: review.name },
    reviewRating: { '@type': 'Rating', ratingValue: review.rating, bestRating: 5 },
    reviewBody: review.text,
  }));
