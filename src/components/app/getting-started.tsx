import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { router, type Href } from 'expo-router';
import { Check, ChevronRight, X } from 'lucide-react-native';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Platform, Pressable, View } from 'react-native';

import { requestLocation } from '@/components/app/onboarding';
import { Surface } from '@/components/app/primitives';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { FEATURES } from '@/config/features';
import { classesForUser } from '@/data/selectors';
import { useMe, useStore } from '@/data/store';
import { useCount } from '@/data/use-live';
import { usePrefs } from '@/hooks/use-prefs';
import { enablePush, PUSH_SUPPORTED } from '@/lib/push';
import { cn } from '@/lib/utils';

/* ------------------------------------------------------- hidden flag per account */

const KEY = (nim: string) => `labsync.getting-started.hidden.${nim}`;
const hidden = new Map<string, boolean>();
const listeners = new Set<() => void>();
function useHidden(nim: string) {
  useEffect(() => {
    if (hidden.has(nim)) return;
    AsyncStorage.getItem(KEY(nim))
      .then((v) => hidden.set(nim, v === '1'))
      .catch(() => hidden.set(nim, false))
      .finally(() => listeners.forEach((l) => l()));
  }, [nim]);
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => hidden.get(nim) ?? true,
    () => true,
  );
}
function hide(nim: string) {
  hidden.set(nim, true);
  AsyncStorage.setItem(KEY(nim), '1').catch(() => undefined);
  listeners.forEach((l) => l());
}

/** Current location permission without prompting. */
function useLocationGranted() {
  const [granted, setGranted] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      if (Platform.OS === 'web') {
        const perms = typeof navigator !== 'undefined' ? navigator.permissions : undefined;
        const r = await perms?.query({ name: 'geolocation' as PermissionName }).catch(() => null);
        if (alive) setGranted(r ? r.state === 'granted' : false);
        return;
      }
      const r = await Location.getForegroundPermissionsAsync().catch(() => null);
      if (alive) setGranted(!!r?.granted);
    })();
    return () => {
      alive = false;
    };
  }, []);
  return [granted, setGranted] as const;
}

interface Step {
  key: string;
  label: string;
  hint: string;
  done: boolean;
  go: () => void;
}

/**
 * "Mulai di sini": the first things worth doing in this role, ticked off from real data
 * (a first check-in, a published grade, every class staffed…). Gone once done or hidden.
 */
export function GettingStarted() {
  const { state } = useStore();
  const me = useMe();
  const prefs = usePrefs();
  const isHidden = useHidden(me.nim);
  const [location, setLocation] = useLocationGranted();
  // Koordinator: counted by the server, not by loading every account.
  const loose = useCount(me.role === 'SUPERADMIN' ? { coll: 'users', where: [['role', '==', 'PRAKTIKAN'], ['classCount', '==', 0]] } : null);
  const push = (href: Href) => () => router.push(href);

  const steps = useMemo<Step[]>(() => {
    const classes = classesForUser(state, me);
    const classIds = new Set(classes.map((c) => c.id));
    const bar = { key: 'bar', label: 'Atur beranda & bottom bar', hint: 'Pintasan di atas atau jadwal dulu, terserah kamu', done: !!state.navPrefs[me.nim] || !!state.homePrefs[me.nim], go: push('/atur-beranda') };
    const notif = {
      key: 'notif',
      label: 'Nyalakan notifikasi',
      hint: FEATURES.grades ? 'Sesi dibuka, izin, nilai keluar' : 'Sesi dibuka, jadwal berubah, izin',
      done: prefs.push === 'granted' || !PUSH_SUPPORTED,
      go: () => void enablePush(),
    };
    if (me.role === 'PRAKTIKAN') {
      return [
        {
          key: 'loc',
          label: 'Izinkan lokasi',
          hint: 'Dipakai hanya saat presensi',
          done: location === true,
          go: () => void requestLocation().then(setLocation),
        },
        notif,
        {
          key: 'first',
          label: 'Presensi pertama',
          hint: 'Dari Beranda saat sesi dibuka',
          done: state.attendance.some((a) => a.nim === me.nim && a.method !== 'MANUAL'),
          go: push('/presensi'),
        },
        bar,
      ];
    }
    if (me.role === 'ASISTEN') {
      const mine = state.sessions.filter((s) => classIds.has(s.classId));
      return [
        { key: 'open', label: 'Buka sesi pertama', hint: 'Pilih mode presensi: lokasi, QR, atau bebas', done: mine.some((s) => !!s.openedAt), go: push('/jadwal') },
        ...(FEATURES.grades
          ? [
              {
                key: 'publish',
                label: 'Terbitkan nilai',
                hint: 'Kolom nilai baru berstatus draf',
                done: state.assignments.some((a) => classIds.has(a.classId) && a.published === true),
                go: push(classes[0] ? `/kelas/${classes[0].id}` : '/kelas'),
              },
            ]
          : []),
        {
          key: 'note',
          label: 'Tulis catatan untuk praktikan',
          hint: FEATURES.grades ? 'Ketuk nama di tab Nilai' : 'Ketuk ikon catatan di rekap sesi',
          done: state.notes.some((n) => n.authorNim === me.nim),
          go: push(FEATURES.grades && classes[0] ? `/kelas/${classes[0].id}` : '/jadwal'),
        },
        notif,
      ];
    }
    const empty = state.classes.filter((c) => !c.assistantNims.length).length;
    return [
      { key: 'staff', label: 'Semua kelas punya asisten', hint: empty ? `${empty} kelas belum punya asisten` : 'Lengkap', done: empty === 0, go: push('/admin') },
      { key: 'enrol', label: 'Semua praktikan masuk kelas', hint: loose ? `${loose} praktikan belum masuk kelas` : loose === null ? 'Menghitung…' : 'Lengkap', done: loose === 0, go: push('/admin') },
      { key: 'labs', label: 'Cek radius lab', hint: 'Pakai citra satelit untuk titik yang tepat', done: state.labs.every((l) => !!l.updatedAt), go: push('/lab') },
      bar,
    ];
  }, [state, me, prefs.push, location, loose]); // eslint-disable-line react-hooks/exhaustive-deps

  const left = steps.filter((s) => !s.done).length;
  if (isHidden || left === 0) return null;
  const pct = Math.round(((steps.length - left) / steps.length) * 100);

  return (
    <Surface className="gap-3 p-4">
      <View className="flex-row items-center gap-3">
        <View className="min-w-0 flex-1">
          <Text className="font-display text-xl font-extrabold uppercase leading-6">Mulai di sini</Text>
          <Text className="text-muted-foreground text-xs">
            {steps.length - left} dari {steps.length} selesai
          </Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Sembunyikan daftar mulai" onPress={() => hide(me.nim)} hitSlop={10} className="active:opacity-60">
          <Icon as={X} className="text-muted-foreground size-5" />
        </Pressable>
      </View>
      <View className="bg-muted h-2 overflow-hidden rounded-full">
        <View className="bg-success h-full rounded-full" style={{ width: `${pct}%` }} />
      </View>
      <View className="gap-1">
        {steps.map((s) => (
          <Pressable
            key={s.key}
            accessibilityRole="button"
            accessibilityState={{ checked: s.done }}
            disabled={s.done}
            onPress={s.go}
            className={cn('flex-row items-center gap-3 rounded-2xl px-2 py-2.5', !s.done && 'active:bg-accent')}
          >
            <View className={cn('size-7 items-center justify-center rounded-full border-2', s.done ? 'bg-success border-success' : 'border-input')}>
              {s.done && <Icon as={Check} className="text-on-bright size-4" strokeWidth={3} />}
            </View>
            <View className="min-w-0 flex-1">
              <Text className={cn('text-[15px] font-semibold', s.done && 'text-muted-foreground line-through')}>{s.label}</Text>
              {!s.done && <Text className="text-muted-foreground text-xs">{s.hint}</Text>}
            </View>
            {!s.done && <Icon as={ChevronRight} className="text-muted-foreground size-4" />}
          </Pressable>
        ))}
      </View>
    </Surface>
  );
}
