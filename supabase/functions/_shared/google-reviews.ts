// Pure helpers for copying Google Business Profile reviews onto the website.

export const GOOGLE_REVIEWS_LOCATION = 'accounts/110971596606223938958/locations/3456759807330188083';

const STARS: Record<string, number> = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };

export type GoogleApiReview = {
  reviewId?: string;
  reviewer?: { displayName?: string; isAnonymous?: boolean };
  starRating?: string;
  comment?: string;
  createTime?: string;
  updateTime?: string;
  reviewReply?: { comment?: string };
};

export type ReviewRow = {
  google_review_id: string;
  reviewer_name: string;
  rating: number;
  comment: string | null;
  reply: string | null;
  reviewed_at: string;
  review_updated_at: string | null;
};

/** Google prefixes machine translations; keep only what the customer actually wrote. */
export function cleanReviewText(text: string | undefined | null): string | null {
  if (!text) return null;
  let value = text;
  const original = value.match(/\(Original\)\s*([\s\S]*)$/);
  if (original) value = original[1];
  else value = value.replace(/^\(Translated by Google\)\s*/, '');
  value = value.replace(/\s+/g, ' ').trim();
  return value ? value.slice(0, 4000) : null;
}

/** Returns null for anything that is not a usable review (no id, no star rating, no date). */
export function toReviewRow(review: GoogleApiReview): ReviewRow | null {
  const rating = STARS[review.starRating ?? ''];
  if (!review.reviewId || !rating || !review.createTime || Number.isNaN(Date.parse(review.createTime))) return null;
  const name = review.reviewer?.isAnonymous ? '' : (review.reviewer?.displayName ?? '').trim();
  return {
    google_review_id: review.reviewId,
    reviewer_name: (name || 'Google user').slice(0, 120),
    rating,
    comment: cleanReviewText(review.comment),
    reply: cleanReviewText(review.reviewReply?.comment),
    reviewed_at: review.createTime,
    review_updated_at: review.updateTime && !Number.isNaN(Date.parse(review.updateTime)) ? review.updateTime : null,
  };
}

/** Google's own average, to one decimal; falls back to the mean of the rows we hold. */
export function summarize(rows: ReviewRow[], averageRating?: number, totalReviewCount?: number) {
  const count = Number.isInteger(totalReviewCount) && (totalReviewCount as number) >= 0 ? (totalReviewCount as number) : rows.length;
  const mean = rows.length ? rows.reduce((sum, row) => sum + row.rating, 0) / rows.length : 0;
  const average = typeof averageRating === 'number' && averageRating >= 1 && averageRating <= 5 ? averageRating : mean;
  return { average_rating: Math.round(average * 10) / 10, review_count: count };
}

/** Reviews missing from Google are removed from the site only when we are sure we read the whole list. */
export function canRemoveMissing(rowsRead: number, skipped: number, totalReviewCount?: number): boolean {
  return skipped === 0 && rowsRead > 0 && typeof totalReviewCount === 'number' && rowsRead >= totalReviewCount;
}
