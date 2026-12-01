import type { LeaveSentiment, SentimentLabel } from '@/data/types';
import edomModel from '@/lib/ai/model-edom.json';
import { createSentimentClassifier as rawCreateSentimentClassifier } from '@/lib/ai/sentiment';

interface RawSentimentPrediction {
  label: string | null;
  status: string;
  scores: number[] | null;
  scoreType?: string;
  experimental?: boolean;
}

const createSentimentClassifier = rawCreateSentimentClassifier as (model: unknown) => (text: string) => RawSentimentPrediction;

const VALID_LABELS = new Set<SentimentLabel>(['positif', 'negatif', 'netral']);

function unavailableSentiment(analyzedAt: number): LeaveSentiment {
  return {
    label: null,
    status: 'unavailable',
    model: 'edom-tfidf',
    analyzedAt,
  };
}

/**
 * Builds a safe wrapper around Doctor3131/ppk-rn-expo-58/ai/sentiment.js + model-edom.json.
 * Never treats `label: null` as `'netral'`, and falls back to `status: 'unavailable'` on any error.
 */
export function createLeaveSentimentAnalyzer(model: unknown = edomModel): (reason: string, now?: number) => LeaveSentiment {
  let classify: ((text: string) => RawSentimentPrediction) | null = null;
  try {
    classify = createSentimentClassifier(model);
  } catch {
    classify = null;
  }

  return function analyze(reason: string, now = Date.now()): LeaveSentiment {
    if (!classify) return unavailableSentiment(now);
    try {
      const input = typeof reason === 'string' ? reason : '';
      const res = classify(input);
      if (res.status === 'predicted' && res.label !== null && VALID_LABELS.has(res.label as SentimentLabel)) {
        const maxScore = Array.isArray(res.scores) && res.scores.length > 0 ? Math.max(...res.scores) : undefined;
        return {
          label: res.label as SentimentLabel,
          ...(maxScore !== undefined && Number.isFinite(maxScore) ? { score: Math.round(maxScore * 1000) / 1000 } : {}),
          status: 'predicted',
          model: 'edom-tfidf',
          analyzedAt: now,
        };
      }
      if (res.label === null && (res.status === 'unknown_vocabulary' || res.status === 'empty_input')) {
        return {
          label: null,
          status: res.status,
          model: 'edom-tfidf',
          analyzedAt: now,
        };
      }
      return unavailableSentiment(now);
    } catch {
      return unavailableSentiment(now);
    }
  };
}

const defaultAnalyzer = createLeaveSentimentAnalyzer(edomModel);

export function analyzeLeaveSentiment(reason: string): LeaveSentiment {
  return defaultAnalyzer(reason);
}
