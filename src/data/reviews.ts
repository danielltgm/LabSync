import type { Sentiment } from '@/lib/sentiment';

import type { Attendance, ReviewSummary, Session, SessionReview } from './types';

/*
 * Meeting reviews (ulasan pertemuan). A praktikan who attended (hadir or terlambat) rates a finished
 * meeting 1–5 with an optional comment, within a few days of its end. Their asprak only ever see the
 * anonymous summary; the review itself is readable by its author and the aslab.
 */

export const REVIEW_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;
export const REVIEW_COMMENT_MAX = 400;

export const SENTIMENTS: Sentiment[] = ['positif', 'netral', 'negatif', 'tidak_terbaca'];

export const reviewId = (sessionId: string, nim: string) => `${sessionId}__${nim}`;

/** Until when a meeting can be reviewed (from its scheduled end, or when it was closed if later). */
export const reviewDeadline = (s: Pick<Session, 'endsAt' | 'closedAt'>) => Math.max(s.endsAt, s.closedAt ?? 0) + REVIEW_WINDOW_MS;

export type ReviewBlock = 'BELUM_SELESAI' | 'TIDAK_HADIR' | 'TUTUP';

/** Whether this praktikan may review the meeting now, or why not. */
export function reviewBlock(session: Pick<Session, 'status' | 'endsAt' | 'closedAt'>, record: Pick<Attendance, 'status'> | undefined, now: number): ReviewBlock | null {
  if (session.status !== 'SELESAI') return 'BELUM_SELESAI';
  if (!record || (record.status !== 'HADIR' && record.status !== 'TERLAMBAT')) return 'TIDAK_HADIR';
  if (now > reviewDeadline(session)) return 'TUTUP';
  return null;
}

/** The anonymous summary of one meeting's reviews. */
export function summarizeReviews(session: Pick<Session, 'id' | 'classId'>, reviews: SessionReview[], now = Date.now()): ReviewSummary {
  const mine = reviews.filter((r) => r.sessionId === session.id);
  const dist = [0, 0, 0, 0, 0];
  const sentiment = Object.fromEntries(SENTIMENTS.map((s) => [s, 0])) as Record<Sentiment, number>;
  for (const r of mine) {
    dist[Math.min(5, Math.max(1, Math.round(r.rating))) - 1] += 1;
    if (r.sentiment) sentiment[r.sentiment] += 1;
  }
  const total = mine.reduce((sum, r) => sum + r.rating, 0);
  const comments = mine
    .filter((r) => r.comment?.trim())
    .map((r) => ({ rating: r.rating, text: r.comment!.trim(), ...(r.sentiment ? { sentiment: r.sentiment } : {}) }))
    // Fixed order (not by time) so the list doesn't tell who wrote what.
    .sort((a, b) => a.rating - b.rating || a.text.localeCompare(b.text));
  return {
    id: session.id,
    sessionId: session.id,
    classId: session.classId,
    count: mine.length,
    avg: mine.length ? Math.round((total / mine.length) * 10) / 10 : 0,
    dist,
    sentiment,
    comments,
    updatedAt: now,
  };
}
