import { Lock, MessageSquareText, Sparkles, X } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { Surface } from '@/components/app/primitives';
import { SENTIMENT_META, SentimentPill } from '@/components/app/sentiment';
import { Pill } from '@/components/app/status';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { Textarea } from '@/components/ui/textarea';
import { REVIEW_COMMENT_MAX, reviewBlock, reviewDeadline, reviewId } from '@/data/reviews';
import { attendanceFor, attendedSessions, type SessionView } from '@/data/selectors';
import { useMe, useStore } from '@/data/store';
import type { ReviewSummary, Session } from '@/data/types';
import { setPrefs, usePrefs } from '@/hooks/use-prefs';
import { relativeTime } from '@/lib/format';
import { cn } from '@/lib/utils';

/* ---------------------------------------------------------------- pieces */

/* Ratings are five faces, from "kecewa" to "suka banget", drawn in the app's own colours. */

export const MOODS = [
  { label: '', color: '' },
  { label: 'Kecewa', color: '#F2684D' },
  { label: 'Kurang', color: '#F9A08C' },
  { label: 'Biasa', color: '#F5C443' },
  { label: 'Senang', color: '#A6E4EF' },
  { label: 'Suka banget', color: '#7ED3A0' },
] as const;

const INK = '#1B1B1B';
const MOUTHS = ['', 'M13 29 Q20 22 27 29', 'M14 28.5 Q20 25.5 26 28.5', 'M14 26.5 L26 26.5', 'M13.5 24.5 Q20 30 26.5 24.5', 'M12 23.5 Q20 34 28 23.5 Z'];

/** One rating face. `muted` draws it grey (not picked). */
export function MoodFace({ level, size = 40, muted }: { level: number; size?: number; muted?: boolean }) {
  const n = Math.min(5, Math.max(1, Math.round(level)));
  const fill = muted ? 'rgba(128,128,128,0.16)' : MOODS[n].color;
  const ink = muted ? 'rgba(128,128,128,0.6)' : INK;
  return (
    <Svg width={size} height={size} viewBox="0 0 40 40">
      <Circle cx={20} cy={20} r={19} fill={fill} />
      {n === 5 ? (
        <>
          <Path d="M10.5 17 Q14 12.5 17.5 17" stroke={ink} strokeWidth={2.4} strokeLinecap="round" fill="none" />
          <Path d="M22.5 17 Q26 12.5 29.5 17" stroke={ink} strokeWidth={2.4} strokeLinecap="round" fill="none" />
        </>
      ) : (
        <>
          <Circle cx={14} cy={16.5} r={2.4} fill={ink} />
          <Circle cx={26} cy={16.5} r={2.4} fill={ink} />
        </>
      )}
      {n === 1 && (
        <>
          <Path d="M10.5 11.5 L16.5 13.5" stroke={ink} strokeWidth={2.2} strokeLinecap="round" />
          <Path d="M29.5 11.5 L23.5 13.5" stroke={ink} strokeWidth={2.2} strokeLinecap="round" />
        </>
      )}
      {n === 5 ? (
        <Path d={MOUTHS[5]} fill={ink} />
      ) : (
        <Path d={MOUTHS[n]} stroke={ink} strokeWidth={2.4} strokeLinecap="round" fill="none" />
      )}
      {n === 5 && !muted && <Circle cx={9} cy={23} r={2.6} fill="#F2684D" opacity={0.35} />}
      {n === 5 && !muted && <Circle cx={31} cy={23} r={2.6} fill="#F2684D" opacity={0.35} />}
    </Svg>
  );
}

/** A rating shown as its face and word ("Senang"). For averages, the nearest face. */
export function Stars({ value, size = 'sm', showLabel = true }: { value: number; size?: 'xs' | 'sm' | 'md'; showLabel?: boolean }) {
  const px = size === 'md' ? 28 : size === 'sm' ? 22 : 18;
  const n = Math.min(5, Math.max(1, Math.round(value)));
  return (
    <View className="flex-row items-center gap-1.5" accessibilityLabel={`${MOODS[n].label}, ${value} dari 5`}>
      <MoodFace level={n} size={px} />
      {showLabel && <Text className={cn('font-semibold', size === 'xs' ? 'text-[11px]' : 'text-xs')}>{MOODS[n].label}</Text>}
    </View>
  );
}

function StarInput({ value, onChange, big }: { value: number; onChange: (n: number) => void; big?: boolean }) {
  const px = big ? 46 : 40;
  return (
    <View className="gap-2">
      <View className="flex-row justify-between gap-1">
        {[1, 2, 3, 4, 5].map((n) => {
          const on = value === n;
          return (
            <Pressable
              key={n}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={MOODS[n].label}
              hitSlop={4}
              onPress={() => onChange(n)}
              className="items-center gap-1 active:opacity-80"
            >
              <View className={cn('rounded-full border-[3px] p-0.5', on ? 'border-foreground' : 'border-transparent')} style={on ? { transform: [{ scale: 1.08 }] } : undefined}>
                <MoodFace level={n} size={px} muted={!!value && !on} />
              </View>
              <Text className={cn('text-[10px] font-semibold', on ? 'text-foreground' : 'text-muted-foreground')}>{MOODS[n].label}</Text>
            </Pressable>
          );
        })}
      </View>
      {!value && <Text className="text-muted-foreground text-xs font-medium">Ketuk wajah yang paling pas</Text>}
    </View>
  );
}

const PRIVACY = 'Asprak hanya melihat ringkasan tanpa nama.';

/* ---------------------------------------------------------------- praktikan */

/**
 * The praktikan's review of one meeting: the form while it can be given, their review once given
 * (editable until the window closes). Nothing for meetings they didn't attend.
 */
export function ReviewPanel({ session, now, compact, onDone }: { session: Session; now: number; compact?: boolean; onDone?: () => void }) {
  const { state, submitReview, toast } = useStore();
  const me = useMe();
  const record = attendanceFor(state, session.id, me.nim);
  const mine = state.reviews.find((r) => r.id === reviewId(session.id, me.nim));
  const blocked = reviewBlock(session, record, now);
  const [editing, setEditing] = useState(false);
  const [rating, setRating] = useState(mine?.rating ?? 0);
  const [comment, setComment] = useState(mine?.comment ?? '');
  const [busy, setBusy] = useState(false);

  if (blocked === 'BELUM_SELESAI' || blocked === 'TIDAK_HADIR') return null;
  if (!mine && blocked === 'TUTUP') return null;

  const open = !blocked;
  if (mine && !editing) {
    return (
      <Surface className="gap-2 p-4">
        <View className="flex-row items-center justify-between gap-2">
          <Text className="font-semibold">Ulasanmu</Text>
          <Stars value={mine.rating} />
        </View>
        {!!mine.comment && <Text className="text-[14px] leading-5">{mine.comment}</Text>}
        <View className="flex-row items-center gap-1.5">
          <Icon as={Lock} className="text-muted-foreground size-3" />
          <Text className="text-muted-foreground min-w-0 flex-1 text-xs">
            {PRIVACY} {open ? `Bisa diubah sampai ${relativeTime(reviewDeadline(session), now)}.` : 'Masa ulasan sudah selesai.'}
          </Text>
        </View>
        {open && (
          <Button variant="outline" size="sm" className="self-start rounded-full" onPress={() => { setRating(mine.rating); setComment(mine.comment ?? ''); setEditing(true); }}>
            <Text>Ubah ulasan</Text>
          </Button>
        )}
      </Surface>
    );
  }

  const send = async () => {
    if (!rating || busy) return;
    setBusy(true);
    try {
      const res = await submitReview({ sessionId: session.id, rating, comment: comment.trim() || undefined });
      if (res && 'ok' in res && !res.ok) {
        toast({ title: res.reason === 'TUTUP' ? 'Masa ulasan sudah selesai' : 'Ulasan belum bisa dikirim', tone: 'danger' });
        return;
      }
      setEditing(false);
      toast({ title: mine ? 'Ulasan diperbarui' : 'Terima kasih atas ulasanmu', body: PRIVACY, tone: 'success' });
      onDone?.();
    } catch {
      // The store already showed the error.
    } finally {
      setBusy(false);
    }
  };

  return (
    <Surface className={cn('gap-3', compact ? 'p-4' : 'p-5')}>
      <StarInput value={rating} onChange={setRating} big={!compact} />
      {(rating > 0 || !compact) && (
        <>
          <Textarea
            placeholder="Apa yang sudah bagus, apa yang bisa lebih baik? (opsional)"
            value={comment}
            onChangeText={setComment}
            maxLength={REVIEW_COMMENT_MAX}
            className="min-h-20 rounded-2xl"
          />
          <View className="flex-row items-center gap-1.5">
            <Icon as={Lock} className="text-muted-foreground size-3" />
            <Text className="text-muted-foreground min-w-0 flex-1 text-xs">{PRIVACY}</Text>
            <Text className="text-muted-foreground text-xs">{comment.length}/{REVIEW_COMMENT_MAX}</Text>
          </View>
          <View className="flex-row gap-2">
            {editing && (
              <Button variant="ghost" className="rounded-xl" onPress={() => setEditing(false)}>
                <Text>Batal</Text>
              </Button>
            )}
            <Button className="flex-1 rounded-xl" disabled={!rating || busy} onPress={() => void send()}>
              <Text>{busy ? 'Mengirim…' : mine ? 'Simpan ulasan' : 'Kirim ulasan'}</Text>
            </Button>
          </View>
        </>
      )}
    </Surface>
  );
}

/** The most recent meeting this praktikan may still review (and hasn't, and didn't put off). */
export function usePendingReview(now: number): SessionView | null {
  const { state } = useStore();
  const me = useMe();
  const { reviewSkipped } = usePrefs();
  const done = new Set(state.reviews.filter((r) => r.nim === me.nim).map((r) => r.sessionId));
  return (
    attendedSessions(state, me)
      .filter((s) => !done.has(s.id) && !reviewSkipped.includes(s.id) && !reviewBlock(s, attendanceFor(state, s.id, me.nim), now))
      .sort((a, b) => b.endsAt - a.endsAt)[0] ?? null
  );
}

/** Beranda: a short ask to review the last meeting, with the stars right there. */
export function ReviewPrompt({ now }: { now: number }) {
  const session = usePendingReview(now);
  const { reviewSkipped } = usePrefs();
  if (!session) return null;
  return (
    <View className="gap-3">
      <View className="flex-row items-center justify-between gap-2">
        <View className="min-w-0 flex-1">
          <Text className="text-[17px] font-bold" numberOfLines={1}>Gimana P{session.meetingNo} tadi?</Text>
          <Text className="text-muted-foreground text-[13px]" numberOfLines={1}>{session.course.name} · {session.topic}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Nanti saja"
          hitSlop={8}
          onPress={() => setPrefs({ reviewSkipped: [...reviewSkipped, session.id].slice(-30) })}
          className="active:bg-accent size-9 items-center justify-center rounded-full"
        >
          <Icon as={X} className="text-muted-foreground size-4" />
        </Pressable>
      </View>
      <ReviewPanel key={session.id} session={session} now={now} compact />
    </View>
  );
}

/* ---------------------------------------------------------------- asprak */

/** Anonymous summary of a meeting's reviews, for its asprak. */
export function ReviewSummaryCard({ summary, attended }: { summary: ReviewSummary | undefined; attended: number }) {
  if (!summary || !summary.count) {
    return (
      <Surface className="gap-1 p-4">
        <View className="flex-row items-center gap-2">
          <Icon as={MessageSquareText} className="text-muted-foreground size-4" />
          <Text className="text-sm font-semibold">Belum ada ulasan</Text>
        </View>
        <Text className="text-muted-foreground text-xs">Praktikan yang hadir diajak memberi ulasan selama 3 hari setelah sesi ditutup. {PRIVACY}</Text>
      </Surface>
    );
  }
  const top = Math.max(...summary.dist, 1);
  const s = summary.sentiment;
  return (
    <Surface className="gap-4 p-4">
      <View className="flex-row items-center gap-4">
        <View className="items-center">
          <Text className="font-display text-[44px] font-extrabold leading-[46px]">{summary.avg.toFixed(1)}</Text>
          <Stars value={summary.avg} size="xs" />
          <Text className="text-muted-foreground mt-1 text-xs">{summary.count}{attended ? ` dari ${attended}` : ''} ulasan</Text>
        </View>
        <View className="min-w-0 flex-1 gap-1">
          {[5, 4, 3, 2, 1].map((n) => (
            <View key={n} className="flex-row items-center gap-2">
              <MoodFace level={n} size={16} />
              <View className="bg-foreground/10 h-2 flex-1 overflow-hidden rounded-full">
                <View className="h-full rounded-full" style={{ width: `${(summary.dist[n - 1] / top) * 100}%`, backgroundColor: MOODS[n].color }} />
              </View>
              <Text className="text-muted-foreground w-5 text-right font-mono text-[11px]">{summary.dist[n - 1]}</Text>
            </View>
          ))}
        </View>
      </View>

      {(s.positif || s.netral || s.negatif) > 0 && (
        <View className="gap-2">
          <View className="flex-row items-center gap-1.5">
            <Icon as={Sparkles} className="text-primary size-3.5" />
            <Text className="text-xs font-semibold">Nada komentar (model lokal)</Text>
          </View>
          <View className="flex-row flex-wrap gap-1.5">
            {(['positif', 'netral', 'negatif'] as const).map((k) => (s[k] ? <Pill key={k} tone={SENTIMENT_META[k].tone} label={`${s[k]} ${SENTIMENT_META[k].label.toLowerCase()}`} dot /> : null))}
            {s.tidak_terbaca ? <Pill tone="neutral" label={`${s.tidak_terbaca} tidak terbaca`} /> : null}
          </View>
        </View>
      )}

      {summary.comments.length > 0 && (
        <View className="gap-2">
          {summary.comments.map((c, i) => (
            <View key={i} className="bg-muted gap-1.5 rounded-2xl p-3">
              <View className="flex-row items-center justify-between gap-2">
                <Stars value={c.rating} size="xs" />
                <SentimentPill sentiment={c.sentiment} />
              </View>
              <Text className="text-[13px] leading-5">{c.text}</Text>
            </View>
          ))}
        </View>
      )}
      <Text className="text-muted-foreground text-[11px] leading-4">
        Tanpa nama dan tidak berurutan waktu. Nada dibaca model lokal dari data evaluasi perkuliahan, bisa keliru: baca komentarnya langsung.
      </Text>
    </Surface>
  );
}

/** Compact "★ 4.3 · 12" for a meeting row (not a button itself: it sits inside the row's button). */
export function ReviewBadge({ summary }: { summary?: ReviewSummary }) {
  if (!summary?.count) return null;
  return (
    <View accessibilityLabel={`Rating ${summary.avg.toFixed(1)} dari ${summary.count} ulasan`} className="bg-muted flex-row items-center gap-1 self-start rounded-full py-0.5 pl-0.5 pr-2">
      <MoodFace level={summary.avg} size={18} />
      <Text className="font-mono text-[11px] font-bold">
        {summary.avg.toFixed(1)} · {summary.count}
      </Text>
    </View>
  );
}
