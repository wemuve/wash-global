import { describe, expect, it } from 'bun:test';
import { canRemoveMissing, cleanReviewText, summarize, toReviewRow } from '../supabase/functions/_shared/google-reviews';
import { buildReviewSchema, initialsFor, toDisplayReviews } from '../src/data/customerReviews';

const api = (over = {}) => ({
  reviewId: 'abc', reviewer: { displayName: 'Misozi Mutalama' }, starRating: 'FIVE',
  comment: 'Arrived on time and cleaned the pool to perfection',
  createTime: '2026-12-10T18:08:49Z', updateTime: '2026-12-10T18:08:49Z', ...over,
});

describe('Google review sync', () => {
  it('copies name, stars, text and date', () => {
    expect(toReviewRow(api())).toEqual({
      google_review_id: 'abc', reviewer_name: 'Misozi Mutalama', rating: 5,
      comment: 'Arrived on time and cleaned the pool to perfection', reply: null,
      reviewed_at: '2026-12-10T18:08:49Z', review_updated_at: '2026-12-10T18:08:49Z',
    });
  });

  it('keeps every star rating, low ones included', () => {
    expect(toReviewRow(api({ starRating: 'ONE' }))?.rating).toBe(1);
    expect(toReviewRow(api({ starRating: 'FOUR' }))?.rating).toBe(4);
  });

  it('keeps a rating without text and rejects unusable entries', () => {
    expect(toReviewRow(api({ comment: undefined }))?.comment).toBeNull();
    expect(toReviewRow(api({ starRating: 'STAR_RATING_UNSPECIFIED' }))).toBeNull();
    expect(toReviewRow(api({ reviewId: undefined }))).toBeNull();
  });

  it('shows the customer’s own words, not Google’s translation', () => {
    expect(cleanReviewText('(Translated by Google) Very good\n\n(Original)\nMeget godt')).toBe('Meget godt');
  });

  it('uses Google’s rating to one decimal', () => {
    const rows = ['FIVE', 'FIVE', 'FIVE', 'FOUR'].map((starRating, i) => toReviewRow(api({ reviewId: `r${i}`, starRating }))!);
    expect(summarize(rows, 4.8000001907, 4)).toEqual({ average_rating: 4.8, review_count: 4 });
    expect(summarize(rows)).toEqual({ average_rating: 4.8, review_count: 4 });
  });

  it('removes missing reviews only after reading the whole list', () => {
    expect(canRemoveMissing(4, 0, 4)).toBe(true);
    expect(canRemoveMissing(3, 0, 4)).toBe(false);
    expect(canRemoveMissing(4, 1, 4)).toBe(false);
    expect(canRemoveMissing(0, 0, 0)).toBe(false);
  });
});

describe('Reviews shown on the site', () => {
  const stored = [
    { google_review_id: 'a', reviewer_name: 'Clive Simachela', rating: 4, comment: 'Good cleaning services' },
    { google_review_id: 'b', reviewer_name: 'Stars Only', rating: 2, comment: null },
  ];
  it('shows written reviews of any rating and skips star-only ones', () => {
    expect(toDisplayReviews(stored)).toEqual([{ id: 'a', name: 'Clive Simachela', rating: 4, text: 'Good cleaning services', initials: 'CS' }]);
    expect(toDisplayReviews([{ ...stored[1], comment: 'Late arrival' }])[0].rating).toBe(2);
  });
  it('builds initials and search data', () => {
    expect(initialsFor('Sompwe L. Chanda')).toBe('SC');
    expect(buildReviewSchema(toDisplayReviews(stored))[0].reviewRating.ratingValue).toBe(4);
  });
});
