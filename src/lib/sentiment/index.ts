/*
 * Local sentiment model for short Indonesian comments: positif / netral / negatif.
 *
 * TF-IDF (unigram + bigram) + LinearSVC, exported to JSON and run in plain JS: no network, no native
 * code. Model from github.com/Doctor3131/ppk-rn-expo-58 (ai/), trained on the public EDOM lecturer-
 * evaluation comments (github.com/samfch/edom-sentiment, MIT). It is a research baseline, not tuned on
 * practicum comments, and its neutral class is the weakest: treat the label as a hint for people, never
 * as a decision. A comment with no known words gets `null`, which is "not readable", not "neutral".
 *
 * Where it runs: on Android/iOS the app runs it on the phone (./device.native.ts) and sends the label
 * with the action; on web the server runs it (src/server/act.ts), so the web bundle stays small.
 */

import modelJson from './model-edom.json';

export type SentimentLabel = 'positif' | 'netral' | 'negatif';

/** What gets stored with a leave reason or a review: the label, or `tidak_terbaca` when the model knew no word. */
export type Sentiment = SentimentLabel | 'tidak_terbaca';

interface Model {
  schema_version: number;
  preprocessing: string;
  algorithm: string;
  labels: SentimentLabel[];
  aliases: Record<string, string>;
  vocabulary: Record<string, number>;
  idf: number[];
  weights: number[][];
  bias: number[];
}

const SUPPORTED = ['ascii_lowercase_words_unigram_bigram_sublinear_tf_l2_v1', 'unicode_nfkd_ascii_words_unigram_bigram_sublinear_tf_l2_v1'];

let checked = false;
function load(): Model {
  const m = modelJson as unknown as Model;
  if (!checked) {
    if (m.schema_version !== 1 || !SUPPORTED.includes(m.preprocessing)) throw new Error('Unsupported sentiment model format');
    checked = true;
  }
  return m;
}

const owns = (obj: object, key: string) => Object.prototype.hasOwnProperty.call(obj, key);

/** Scores one comment. `label` is null for empty text or text with no word the model knows. */
export function analyzeSentiment(text: string): { label: SentimentLabel | null; scores: number[] | null } {
  const m = load();
  const normalized = m.preprocessing.startsWith('unicode_')
    ? text.replace(/<[^>]*>/g, ' ').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    : text.toLowerCase();
  const words = (normalized.match(/[a-z0-9]+/g) ?? []).map((w) => (owns(m.aliases, w) ? m.aliases[w] : w));
  const grams = words.concat(words.slice(1).map((w, i) => `${words[i]} ${w}`));
  const counts = new Map<number, number>();
  for (const gram of grams) {
    if (owns(m.vocabulary, gram)) {
      const index = m.vocabulary[gram];
      counts.set(index, (counts.get(index) ?? 0) + 1);
    }
  }
  if (counts.size === 0) return { label: null, scores: null };
  const values = Array.from(counts, ([i, count]) => [i, (1 + Math.log(count)) * m.idf[i]] as const);
  const norm = Math.sqrt(values.reduce((sum, [, v]) => sum + v ** 2, 0));
  const scores = m.weights.map((w, c) => values.reduce((score, [i, v]) => score + (w[i] * v) / norm, m.bias[c]));
  return { label: m.labels[scores.indexOf(Math.max(...scores))], scores };
}

const SENTIMENTS: readonly Sentiment[] = ['positif', 'netral', 'negatif', 'tidak_terbaca'];

/** A label sent by a client (the phone runs the model itself), or undefined when it isn't one. */
export function cleanSentiment(value: unknown): Sentiment | undefined {
  return SENTIMENTS.includes(value as Sentiment) ? (value as Sentiment) : undefined;
}

/** The stored form: a label, or `tidak_terbaca`. Empty text gives undefined (nothing to store). */
export function sentimentOf(text: string | undefined): Sentiment | undefined {
  if (!text?.trim()) return undefined;
  return analyzeSentiment(text).label ?? 'tidak_terbaca';
}
