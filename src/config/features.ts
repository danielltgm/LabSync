/**
 * Feature switches. One place to turn a whole feature off without deleting its code.
 *
 * A disabled feature disappears from the UI (tabs, sections, home blocks, shortcuts, widgets),
 * its routes redirect away, the app stops subscribing to its Firestore collections, and the
 * server refuses its actions and stops sending its notifications. The code, types, rules and
 * data stay, so switching a flag back on is the whole change.
 *
 * All three are off by default (the lab doesn't need them, decided 2026-12-01). To try one, set
 * its variable in `.env.local` and restart Expo with `npx expo start --clear`:
 *
 *   EXPO_PUBLIC_FEATURE_GRADES=1
 *   EXPO_PUBLIC_FEATURE_QUIZZES=1
 *   EXPO_PUBLIC_FEATURE_REVIEWS=1
 *
 * EXPO_PUBLIC_* values are baked into the bundle at build time, so an APK or web deploy needs the
 * same variable in its EAS / Vercel environment. Set it on both: the app hides what is off and
 * the API (/api/act) refuses it.
 */

const on = (value: string | undefined) => value === '1' || value === 'true';

export const FEATURES = {
  /** Buku nilai: tab Nilai di kelas, nilai praktikan, export nilai, notifikasi nilai terbit. */
  // Each variable must be read as a literal `process.env.EXPO_PUBLIC_…` so Expo can inline it.
  grades: on(process.env.EXPO_PUBLIC_FEATURE_GRADES),
  /** Kuis terkunci per pertemuan: buat, kerjakan, koreksi (`/kuis/*`). Scores land in `grades`. */
  quizzes: on(process.env.EXPO_PUBLIC_FEATURE_QUIZZES),
  /** Ulasan pertemuan: rating + komentar anonim setelah sesi selesai, ringkasan untuk asprak. */
  reviews: on(process.env.EXPO_PUBLIC_FEATURE_REVIEWS),
} as const;

export type Feature = keyof typeof FEATURES;

/** Firestore collections each feature reads. Skipped by the live store while the feature is off. */
export const FEATURE_COLLECTIONS: Record<Feature, readonly string[]> = {
  grades: ['grades', 'gradeDrafts', 'assignments'],
  quizzes: ['quizzes', 'quizKeys', 'quizAttempts'],
  reviews: ['reviews', 'reviewSummaries'],
};

/** Collections that belong to a feature that is off. */
export const DISABLED_COLLECTIONS: ReadonlySet<string> = new Set(
  (Object.keys(FEATURES) as Feature[]).filter((f) => !FEATURES[f]).flatMap((f) => FEATURE_COLLECTIONS[f]),
);
