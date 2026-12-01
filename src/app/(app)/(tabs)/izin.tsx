import { router } from 'expo-router';
import { FileText, Inbox, Paperclip, Plus } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { Avatar, EmptyState, Segmented, Surface, Grid } from '@/components/app/primitives';
import { Screen, TabTitle } from '@/components/app/screen';
import { SentimentPill } from '@/components/app/sentiment';
import { AiCategoryPill, LEAVE_STATUS, Pill } from '@/components/app/status';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { attendedClasses, taughtClasses, userByNim, viewSession } from '@/data/selectors';
import { useMe, useStore } from '@/data/store';
import type { LeaveDecision, LeaveRequest } from '@/data/types';
import { useDocs, usePaged } from '@/data/use-live';
import { useNow } from '@/hooks/use-now';
import { relativeDay, relativeTime } from '@/lib/format';

export default function LeaveList() {
  const { state } = useStore();
  const me = useMe();
  const now = useNow(30_000);
  const [tab, setTab] = useState<LeaveDecision>('pending');
  // Staff review the leaves of their classes; an asisten who also takes a course has their own too.
  const canReview = me.role !== 'PRAKTIKAN';
  const takesClasses = attendedClasses(state, me).length > 0;
  const [view, setView] = useState<'tinjau' | 'saya'>('tinjau');
  const isStudent = !canReview || (takesClasses && view === 'saya');
  const isAdmin = me.role === 'SUPERADMIN';

  // Koordinator: pending leaves of every class are always loaded; decided ones come page by page.
  const history = usePaged<LeaveRequest>(
    isAdmin && !isStudent && tab !== 'pending' ? { coll: 'leaves', where: [['decision', '==', tab]], orderBy: ['submittedAt', 'desc'] } : null,
    30,
  );
  const pool = useMemo(() => {
    const byId = new Map(state.leaves.map((l) => [l.id, l]));
    history.items.forEach((l) => byId.set(l.id, l));
    return [...byId.values()];
  }, [state.leaves, history.items]);
  useDocs('sessions', 'sessions', pool.map((l) => l.sessionId));
  useDocs('users', 'users', isStudent ? [] : pool.map((l) => l.nim));

  const items = useMemo(() => {
    const taught = new Set(taughtClasses(state, me).map((c) => c.id));
    return pool
      .flatMap((leave) => {
        const raw = state.sessions.find((s) => s.id === leave.sessionId);
        if (!raw) return [];
        const mine = leave.nim === me.nim;
        const visible = isStudent ? mine : !mine && (isAdmin || taught.has(raw.classId));
        return visible ? [{ leave, session: viewSession(state, raw) }] : [];
      })
      .sort((a, b) => b.leave.submittedAt - a.leave.submittedAt);
  }, [state, me, isStudent, isAdmin, pool]);

  const count = (d: LeaveDecision) => items.filter((i) => i.leave.decision === d).length;
  const shown = items.filter((i) => i.leave.decision === tab);

  return (
    <Screen tabs>
      <TabTitle
        eyebrow={isStudent ? 'Riwayat dan status izinmu' : `${count('pending')} menunggu keputusan`}
        title={isStudent ? 'Izin' : 'Tinjau izin'}
        right={
          isStudent ? (
            <Button size="sm" className="h-10 rounded-full px-4" onPress={() => router.push('/izin/baru')}>
              <Icon as={Plus} className="text-primary-foreground size-4" />
              <Text>Ajukan</Text>
            </Button>
          ) : undefined
        }
      />
      {canReview && takesClasses && (
        <Segmented
          value={view}
          onChange={setView}
          options={[
            { value: 'tinjau', label: 'Tinjau izin' },
            { value: 'saya', label: 'Izin saya' },
          ]}
        />
      )}
      <Segmented
        value={tab}
        onChange={setTab}
        options={(['pending', 'approved', 'rejected'] as const).map((d) => ({ value: d, label: LEAVE_STATUS[d].label, count: count(d) }))}
      />

      {shown.length === 0 ? (
        <Surface>
          <EmptyState
            icon={tab === 'pending' ? Inbox : FileText}
            title={tab === 'pending' ? (isStudent ? 'Tidak ada izin yang menunggu' : 'Semua izin sudah ditinjau') : 'Belum ada'}
            body={isStudent && tab === 'pending' ? 'Ajukan izin sebelum pertemuan dimulai agar asisten sempat meninjau.' : undefined}
            actionLabel={isStudent && tab === 'pending' ? 'Ajukan izin' : undefined}
            onAction={() => router.push('/izin/baru')}
          />
        </Surface>
      ) : (
        <Grid>
          {shown.map(({ leave, session }) => {
            const student = userByNim(state, leave.nim);
            return (
              <Pressable
                key={leave.id}
                accessibilityRole="button"
                onPress={() => router.push(`/izin/${leave.id}`)}
                className="bg-card border-border active:bg-accent flex-1 gap-3 rounded-3xl border p-4"
              >
                <View className="flex-row items-center gap-3">
                  {isStudent ? null : <Avatar name={student?.name ?? '?'} size="sm" />}
                  <View className="min-w-0 flex-1">
                    <Text className="text-[15px] font-semibold" numberOfLines={1}>{isStudent ? session.course.name : student?.name}</Text>
                    <Text className="text-muted-foreground text-xs" numberOfLines={1}>
                      {isStudent ? '' : `${session.course.name} · `}P{session.meetingNo} · {relativeDay(session.startsAt, now)}
                    </Text>
                  </View>
                  <Pill tone={LEAVE_STATUS[leave.decision].tone} label={LEAVE_STATUS[leave.decision].label} />
                </View>
                <Text className="text-[14px] leading-5" numberOfLines={2}>{leave.reason}</Text>
                <View className="flex-row flex-wrap items-center gap-2">
                  <AiCategoryPill category={leave.category} />
                  {!isStudent && <SentimentPill sentiment={leave.sentiment} />}
                  {leave.attachmentName && (
                    <View className="flex-row items-center gap-1">
                      <Icon as={Paperclip} className="text-muted-foreground size-3.5" />
                      <Text className="text-muted-foreground text-xs">{leave.attachmentName}</Text>
                    </View>
                  )}
                  <Text className="text-muted-foreground ml-auto text-xs">{relativeTime(leave.submittedAt, now)}</Text>
                </View>
              </Pressable>
            );
          })}
        </Grid>
      )}
      {history.hasMore && (
        <Button variant="outline" className="h-11 self-center rounded-full px-6" onPress={history.more}>
          <Text>{history.loading ? 'Memuat…' : 'Muat lebih banyak'}</Text>
        </Button>
      )}
    </Screen>
  );
}
