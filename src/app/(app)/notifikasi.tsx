import { router, type Href } from 'expo-router';
import { Award, BellOff, CircleExclamationPoint, BellRing, CalendarClock, CheckCheck, CircleCheck, CircleX, Clock, FileText, Inbox, Megaphone, MessageSquareText, Play, Receipt, Star, Wallet } from 'lucide-react-native';
import { useMemo } from 'react';
import { Pressable, View } from 'react-native';

import { EmptyState, IconTile, Surface } from '@/components/app/primitives';
import { PageHeader, Screen, Section } from '@/components/app/screen';
import type { Tone } from '@/components/app/status';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { attendedClasses, studentStats } from '@/data/selectors';
import { useMe, useStore } from '@/data/store';
import type { AppNotification, NotificationType } from '@/data/types';
import { usePaged } from '@/data/use-live';
import { useNow } from '@/hooks/use-now';
import { usePrefs } from '@/hooks/use-prefs';
import { isSameDay, relativeTime } from '@/lib/format';
import { enablePush, PUSH_SUPPORTED } from '@/lib/push';
import { cn } from '@/lib/utils';

const META: Record<NotificationType, { icon: typeof Inbox; tone: Tone }> = {
  SESSION_OPENED: { icon: Play, tone: 'success' },
  SCHEDULE_CHANGED: { icon: CalendarClock, tone: 'warning' },
  LEAVE_APPROVED: { icon: CircleCheck, tone: 'success' },
  LEAVE_REJECTED: { icon: CircleX, tone: 'danger' },
  LEAVE_SUBMITTED: { icon: FileText, tone: 'info' },
  REMINDER: { icon: BellRing, tone: 'brand' },
  GRADE_PUBLISHED: { icon: Award, tone: 'success' },
  NOTE: { icon: MessageSquareText, tone: 'brand' },
  FINE_CREATED: { icon: Receipt, tone: 'danger' },
  PAYMENT_SUCCESS: { icon: Wallet, tone: 'success' },
  PAYMENT_PENDING: { icon: Clock, tone: 'warning' },
  PAYMENT_FAILED: { icon: CircleX, tone: 'danger' },
  REVIEW_REQUEST: { icon: Star, tone: 'warning' },
  SYSTEM: { icon: Megaphone, tone: 'neutral' },
};

export default function NotificationsScreen() {
  const { state, markRead, markAllRead, toast } = useStore();
  const me = useMe();
  const now = useNow(30_000);
  const prefs = usePrefs();
  // Newest first, 30 at a time; older ones load as the list grows (cursor pages, still live).
  const paged = usePaged<AppNotification>({ coll: 'notifications', where: [['nim', '==', me.nim]], orderBy: ['createdAt', 'desc'] }, 30);
  const mine = useMemo(() => {
    // The base listener has the newest ones with up-to-date read marks; pages add the older ones.
    const byId = new Map(paged.items.map((n) => [n.id, n]));
    state.notifications.filter((n) => n.nim === me.nim).forEach((n) => byId.set(n.id, n));
    return [...byId.values()].sort((a, b) => b.createdAt - a.createdAt);
  }, [state.notifications, paged.items, me.nim]);
  const today = mine.filter((n) => isSameDay(n.createdAt, now));
  const earlier = mine.filter((n) => !isSameDay(n.createdAt, now));
  const unread = mine.filter((n) => !n.readAt).length;
  // Attendance below 80% in a class (75% is the cut-off for responsi). Lives here, not on Beranda.
  const atRisk = useMemo(
    () => (attendedClasses(state, me).length ? studentStats(state, me.nim).perClass.filter((p) => p.finished > 0 && p.tally.rate < 80) : []),
    [state, me],
  );
  const below = atRisk.some((p) => p.tally.rate < 75);

  const list = (items: typeof mine) => (
    <Surface className="overflow-hidden">
      {items.map((n, i) => {
        const meta = META[n.type];
        return (
          <Pressable
            key={n.id}
            accessibilityRole="button"
            onPress={() => {
              markRead(n.id);
              if (n.href) router.push(n.href as Href);
            }}
            className={cn('active:bg-accent flex-row gap-3 px-4 py-3.5', i > 0 && 'border-border border-t', !n.readAt && 'bg-brand-soft/40')}
          >
            <IconTile icon={meta.icon} tone={meta.tone} />
            <View className="min-w-0 flex-1 gap-0.5">
              <View className="flex-row items-start gap-2">
                <Text className={cn('min-w-0 flex-1 text-sm', n.readAt ? 'font-medium' : 'font-bold')} numberOfLines={2}>{n.title}</Text>
                <Text className="text-muted-foreground text-xs">{relativeTime(n.createdAt, now)}</Text>
              </View>
              <Text className="text-muted-foreground text-[13px] leading-5" numberOfLines={3}>{n.body}</Text>
            </View>
            {!n.readAt && <View className="bg-primary mt-1.5 size-2 rounded-full" />}
          </Pressable>
        );
      })}
    </Surface>
  );

  return (
    <Screen
      header={
        <PageHeader
          title="Notifikasi"
          subtitle={unread ? `${unread} belum dibaca` : 'Semua sudah dibaca'}
          right={
            unread ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Tandai semua dibaca" onPress={markAllRead} className="active:bg-accent size-10 items-center justify-center rounded-full">
                <Icon as={CheckCheck} className="size-5" />
              </Pressable>
            ) : undefined
          }
        />
      }
    >
      {PUSH_SUPPORTED && prefs.push !== 'granted' && (
        <View className="bg-warning-soft gap-3 rounded-2xl p-4">
          <View className="flex-row gap-3">
            <Icon as={BellOff} className="text-warning-ink mt-0.5 size-5" />
            <View className="min-w-0 flex-1">
              <Text className="text-warning-ink text-sm font-semibold">Push notification tidak aktif</Text>
              <Text className="text-warning-ink text-[13px] leading-5">
                Kamu tidak akan dapat pemberitahuan di luar aplikasi saat sesi dibuka atau jadwal berubah. Semua pemberitahuan tetap tersimpan di sini.
              </Text>
            </View>
          </View>
          <Button size="sm" variant="outline" className="self-start rounded-full" onPress={() => void enablePush().then((r) => toast({ title: r.message, tone: r.ok ? 'success' : 'danger' }))}>
            <Text>Aktifkan notifikasi</Text>
          </Button>
        </View>
      )}
      {atRisk.length > 0 && (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/riwayat')}
          className="bg-mustard flex-row items-start gap-3 rounded-[24px] p-4 active:opacity-90"
        >
          <Icon as={CircleExclamationPoint} className="text-on-bright mt-0.5 size-6" strokeWidth={2.4} />
          <View className="min-w-0 flex-1 gap-1">
            <Text className="text-on-bright font-display text-xl font-extrabold uppercase leading-6">
              {below ? 'Kehadiran di bawah batas' : 'Kehadiran mendekati batas'}
            </Text>
            {atRisk.map((p) => (
              <Text key={p.cls.id} className="text-on-bright text-[13px] font-medium leading-5">
                {p.course.name}: hadir {p.tally.HADIR + p.tally.TERLAMBAT} dari {p.finished} pertemuan ({p.tally.rate}%)
              </Text>
            ))}
            <Text className="text-on-bright text-[13px] leading-5 opacity-80">Minimal 75% untuk ikut responsi. Ketuk untuk lihat riwayat.</Text>
          </View>
        </Pressable>
      )}
      {mine.length === 0 ? (
        <EmptyState icon={Inbox} title="Belum ada notifikasi" body="Pembukaan sesi, perubahan jadwal, dan keputusan izin akan muncul di sini." />
      ) : (
        <>
          {today.length > 0 && <Section title="Hari ini">{list(today)}</Section>}
          {earlier.length > 0 && <Section title="Sebelumnya">{list(earlier)}</Section>}
          {paged.hasMore && (
            <Button variant="outline" className="h-11 self-center rounded-full px-6" onPress={paged.more}>
              <Text>{paged.loading ? 'Memuat…' : 'Muat notifikasi lama'}</Text>
            </Button>
          )}
        </>
      )}
    </Screen>
  );
}
