import { Pill, type Tone } from '@/components/app/status';
import type { Sentiment } from '@/lib/sentiment';

export const SENTIMENT_META: Record<Sentiment, { label: string; tone: Tone }> = {
  positif: { label: 'Positif', tone: 'success' },
  netral: { label: 'Netral', tone: 'neutral' },
  negatif: { label: 'Negatif', tone: 'danger' },
  tidak_terbaca: { label: 'Tidak terbaca', tone: 'neutral' },
};

/** Tone the local model read from a text (izin reasons, review comments). A hint for people, never a decision. */
export function SentimentPill({ sentiment, prefix = 'Nada', className }: { sentiment?: Sentiment; prefix?: string; className?: string }) {
  if (!sentiment) return null;
  const m = SENTIMENT_META[sentiment];
  return <Pill tone={m.tone} label={`${prefix} ${m.label.toLowerCase()}`} dot={sentiment !== 'tidak_terbaca'} className={className} />;
}
