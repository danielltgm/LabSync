import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image } from 'expo-image';
import * as Location from 'expo-location';
import {
  ArrowLeftRight,
  ArrowRight,
  Bell,
  CalendarClock,
  Check,
  Eye,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  type LucideIcon,
  MapPin,
  MessageSquareText,
  QrCode,
  Rocket,
  ShieldCheck,
  Sparkle,
  Upload,
  Users,
} from 'lucide-react-native';
import { type ReactNode, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { type FlatList, Platform, Pressable, useWindowDimensions, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  Extrapolation,
  FadeInDown,
  interpolate,
  interpolateColor,
  type SharedValue,
  useAnimatedReaction,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { Mascot, type MascotMood } from '@/components/app/mascot';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { FEATURES } from '@/config/features';
import { classesForUser, focusSessions, sessionsForUser } from '@/data/selectors';
import { useMe, useStore } from '@/data/store';
import { useCount } from '@/data/use-live';
import { useNow } from '@/hooks/use-now';
import { formatTimeRange, relativeDay } from '@/lib/format';
import { enablePush } from '@/lib/push';
import { cn } from '@/lib/utils';

const ICON = require('../../../assets/images/icon.png');

/* ----------------------------------------------------- seen flag per account */

const KEY = (nim: string) => `labsync.onboarded.v2.${nim}`;
const seen = new Map<string, boolean>();
const loading = new Set<string>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function load(nim: string) {
  if (seen.has(nim) || loading.has(nim)) return;
  loading.add(nim);
  AsyncStorage.getItem(KEY(nim))
    .then((v) => seen.set(nim, v === '1'))
    .catch(() => seen.set(nim, false))
    .finally(() => {
      loading.delete(nim);
      emit();
    });
}

/** Whether this account finished the tour on this device. null while it's being read. */
export function useOnboarded(nim: string | undefined) {
  if (nim) load(nim);
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => (nim ? (seen.get(nim) ?? null) : null),
    () => null,
  );
}

export function markOnboarded(nim: string) {
  seen.set(nim, true);
  AsyncStorage.setItem(KEY(nim), '1').catch(() => undefined);
  emit();
}

/* ------------------------------------------------------------ permissions */

/** Asks for location the same way the attendance screen does (browser prompt on web). */
export async function requestLocation(): Promise<boolean> {
  if (Platform.OS === 'web') {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return false;
    return new Promise((resolve) =>
      navigator.geolocation.getCurrentPosition(
        () => resolve(true),
        () => resolve(false),
        { timeout: 15_000 },
      ),
    );
  }
  const r = await Location.requestForegroundPermissionsAsync().catch(() => null);
  return !!r?.granted;
}

/* ----------------------------------------------------------------- pages */

interface Fact {
  icon: LucideIcon;
  text: string;
  strong?: string;
}
interface Page {
  mood: MascotMood;
  bg: string;
  fg: string;
  sub: string;
  kicker: string;
  title: string;
  body: string;
  facts?: Fact[];
  action?: { label: string; icon: LucideIcon; run: () => Promise<string | null> };
}

const DARK = { fg: 'text-on-bright', sub: 'text-on-bright/80' };
const LIGHT = { fg: 'text-white', sub: 'text-white/85' };

/** Pages built from this account's own data: their classes, next meeting, lab, counts. */
function usePages(): Page[] {
  const { state } = useStore();
  const me = useMe();
  const now = useNow(60_000);
  const admin = me.role === 'SUPERADMIN';
  const praktikanCount = useCount(admin ? { coll: 'users', where: [['role', '==', 'PRAKTIKAN']] } : null);
  const asistenCount = useCount(admin ? { coll: 'users', where: [['role', '==', 'ASISTEN']] } : null);
  return useMemo(() => {
    const first = me.name.replace(/^Dr\.\s*/, '').split(' ')[0];
    const classes = classesForUser(state, me);
    const label = (c: (typeof classes)[number]) => `${state.courses.find((x) => x.id === c.courseId)?.name ?? ''} ${c.label}`;
    const sessions = sessionsForUser(state, me);
    const { live, next } = focusSessions(sessions, now);
    const upcoming = live[0] ?? next;
    const lab = upcoming?.lab ?? state.labs.find((l) => l.id === classes[0]?.labId);
    const when = upcoming ? `${relativeDay(upcoming.startsAt, now)}, ${formatTimeRange(upcoming.startsAt, upcoming.endsAt)}` : undefined;
    const classFacts: Fact[] = classes.slice(0, 3).map((c) => ({ icon: GraduationCap, text: label(c) }));
    if (classes.length > 3) classFacts.push({ icon: GraduationCap, text: `dan ${classes.length - 3} kelas lain` });
    const askLocation = {
      label: 'Izinkan lokasi sekarang',
      icon: MapPin,
      run: async () => ((await requestLocation()) ? 'Lokasi diizinkan' : 'Belum diizinkan, bisa diatur saat presensi'),
    };
    const askNotif = {
      label: 'Nyalakan notifikasi',
      icon: Bell,
      run: async () => (await enablePush()).message,
    };
    const switchPage: Page = {
      mood: 'happy',
      bg: 'bg-sage',
      ...DARK,
      kicker: 'Satu HP, beberapa akun',
      title: 'Ganti akun sekali ketuk.',
      body: 'Punya lebih dari satu akun, atau HP dipakai bergantian? Tambah akun di Profil, lalu pindah lewat tekan lama foto profil di Beranda. Asisten yang juga praktikan cukup satu akun: kelas yang diikuti muncul di Beranda.',
      facts: [
        { icon: ArrowLeftRight, text: 'Tidak perlu ketik kata sandi lagi saat pindah' },
        { icon: ShieldCheck, text: 'Data tiap akun tetap terpisah' },
      ],
    };

    if (me.role === 'PRAKTIKAN') {
      return [
        {
          mood: 'hello',
          bg: 'bg-violet',
          ...LIGHT,
          kicker: 'Selamat datang',
          title: `Halo, ${first}!`,
          body: classes.length
            ? `Kamu terdaftar di ${classes.length} kelas praktikum. Jadwal, presensi, izin${FEATURES.grades ? ', dan nilainya' : ', dan dendanya'} ada di sini.`
            : 'Kamu belum terdaftar di kelas. Asisten atau aslab akan menambahkanmu; kelasnya langsung muncul di Beranda.',
          facts: classFacts,
        },
        {
          mood: 'scan',
          bg: 'bg-coral',
          ...DARK,
          kicker: 'Presensi',
          title: 'Hadir dari dalam lab.',
          body: `Tombol presensi muncul di Beranda saat sesi dibuka, mulai 15 menit sebelum jadwal. Server mengecek kamu ada di radius ${lab ? lab.name : 'lab'}.`,
          facts: [
            ...(upcoming ? [{ icon: CalendarClock, strong: `${upcoming.course.name} P${upcoming.meetingNo}`, text: `${when} · ${upcoming.lab.name}` }] : []),
            ...(lab ? [{ icon: MapPin, text: `Radius ${lab.radiusM} m, akurasi GPS maks. ${lab.maxAccuracyM} m` }] : []),
            { icon: QrCode, text: 'Kadang asisten mewajibkan scan QR yang berganti tiap 15 detik' },
            { icon: ShieldCheck, text: 'Lokasi palsu (fake GPS) langsung ditolak dan dicatat' },
          ],
          action: askLocation,
        },
        {
          mood: 'clipboard',
          bg: 'bg-mustard',
          ...DARK,
          kicker: FEATURES.grades ? 'Izin & nilai' : 'Izin',
          title: 'Izin tanpa chat pribadi.',
          body: 'Tidak bisa hadir? Buka pertemuannya lalu Ajukan izin, lampirkan surat atau foto. Asisten meninjau, keputusannya masuk notifikasi.',
          facts: [
            { icon: FileText, text: 'Alasan izin dipilah otomatis: sakit, keluarga, akademik' },
            ...(FEATURES.grades ? [{ icon: Eye, text: 'Nilai muncul setelah asisten menerbitkannya' }] : []),
            { icon: MessageSquareText, text: 'Catatan asisten tentang tugasmu ada di halaman kelas' },
          ],
        },
        {
          mood: 'determined',
          bg: 'bg-aqua',
          ...DARK,
          kicker: 'Jangan ketinggalan',
          title: 'Kabar langsung ke HP.',
          body: `Sesi dibuka, jadwal pindah, izin disetujui${FEATURES.grades ? ', nilai keluar' : ', denda terbit'}: semuanya dikirim sebagai notifikasi. Pengingat sebelum sesi bisa diatur di Profil.`,
          facts: [
            { icon: Bell, text: 'Pengingat 15 menit sebelum sesi (bisa diubah)' },
            { icon: CalendarClock, text: 'Perubahan jadwal ditandai di Beranda' },
          ],
          action: askNotif,
        },
        switchPage,
      ];
    }

    if (me.role === 'ASISTEN') {
      const students = new Set(classes.flatMap((c) => c.studentNims)).size;
      return [
        {
          mood: 'hello',
          bg: 'bg-violet',
          ...LIGHT,
          kicker: 'Selamat datang, asisten',
          title: `Halo, ${first}!`,
          body: classes.length
            ? `Kamu memegang ${classes.length} kelas dengan ${students} praktikan.`
            : 'Kamu belum ditugaskan ke kelas. Aslab akan menugaskanmu; kelasnya langsung muncul di Beranda.',
          facts: classFacts,
        },
        {
          mood: 'scan',
          bg: 'bg-coral',
          ...DARK,
          kicker: 'Buka sesi',
          title: 'Kamu pilih cara presensinya.',
          body: 'Di halaman pertemuan, pilih mode presensi. Lokasi selalu dicek di semua mode, dan rekap menunjukkan tiap praktikan masuk lewat apa.',
          facts: [
            ...(upcoming ? [{ icon: CalendarClock, strong: `${upcoming.course.name} P${upcoming.meetingNo}`, text: when ?? '' }] : []),
            { icon: MapPin, strong: 'Lokasi saja:', text: 'cukup di radius lab' },
            { icon: QrCode, strong: 'Wajib QR:', text: 'scan QR di layarmu, berganti tiap 15 detik' },
            { icon: ArrowLeftRight, strong: 'Bebas:', text: 'praktikan pilih salah satu' },
          ],
        },
        FEATURES.grades
          ? {
              mood: 'clipboard',
              bg: 'bg-mustard',
              ...DARK,
              kicker: 'Nilai & catatan',
              title: 'Draf dulu, terbit kemudian.',
              body: 'Isi nilai di tab Nilai kelas. Kolom baru berstatus draf; praktikan baru melihatnya setelah kamu menekan Terbitkan.',
              facts: [
                { icon: Eye, text: 'Terbitkan per kolom, tarik lagi kalau ada yang salah' },
                { icon: MessageSquareText, text: 'Ketuk nama praktikan untuk menulis catatan per pertemuan atau seluruh kelas' },
                { icon: FileSpreadsheet, text: 'Export rekap presensi dan nilai ke Excel' },
              ],
            }
          : {
              mood: 'clipboard',
              bg: 'bg-mustard',
              ...DARK,
              kicker: 'Rekap & catatan',
              title: 'Rekap langsung, tanpa kertas.',
              body: 'Rekap sesi menunjukkan siapa hadir, terlambat, izin, atau alpha saat itu juga. Koreksi presensi selalu minta alasan.',
              facts: [
                { icon: MessageSquareText, text: 'Ketuk ikon catatan di rekap untuk menulis catatan per praktikan' },
                { icon: FileSpreadsheet, text: 'Export rekap presensi ke Excel' },
              ],
            },
        {
          mood: 'coding',
          bg: 'bg-aqua',
          ...DARK,
          kicker: 'Di tablet',
          title: 'Semua presensi, satu layar.',
          body: `Di tablet atau laptop, matriks presensi${FEATURES.grades ? ' dan buku nilai' : ''} tampil lebar.${FEATURES.quizzes ? ' Kuis terkunci mendeteksi praktikan yang keluar aplikasi atau membuka jendela lain.' : ''}`,
          facts: [
            { icon: Users, text: 'Izin masuk bisa ditinjau langsung dari Beranda' },
            { icon: ShieldCheck, text: 'Semua perubahan tercatat di log dan tidak bisa dihapus' },
          ],
          action: askNotif,
        },
        switchPage,
      ];
    }

    const emptyClasses = state.classes.filter((c) => !c.assistantNims.length).length;
    const praktikan = praktikanCount ?? '…';
    const asisten = asistenCount ?? '…';
    return [
      {
        mood: 'hello',
        bg: 'bg-violet',
        ...LIGHT,
        kicker: 'Konsol aslab',
        title: `Halo, ${first}!`,
        body: 'Kamu mengatur pengguna, kelas, penugasan asisten, dan ruangan lab.',
        facts: [
          { icon: Users, strong: `${praktikan} praktikan`, text: `· ${asisten} asisten` },
          { icon: GraduationCap, strong: `${state.classes.length} kelas`, text: `· ${state.labs.length} lab` },
        ],
      },
      {
        mood: 'clipboard',
        bg: 'bg-mustard',
        ...DARK,
        kicker: 'Pengguna',
        title: 'Tambah banyak sekaligus.',
        body: 'Tempel daftar dari Excel atau Google Sheets di menu Impor: NIM, nama, email, peran, kelas. Semua baris dicek dulu sebelum disimpan.',
        facts: [
          { icon: Upload, text: 'Angkatan diisi otomatis dari NIM' },
          { icon: Users, text: 'Filter per peran, angkatan, dan yang belum masuk kelas' },
        ],
      },
      {
        mood: 'coding',
        bg: 'bg-coral',
        ...DARK,
        kicker: 'Penugasan',
        title: 'Atur asisten tanpa ribet.',
        body: 'Di tab Penugasan, atur per kelas atau per asisten. Centang banyak sekaligus dari daftar yang bisa dicari; beban tiap asisten terlihat.',
        facts: [{ icon: GraduationCap, strong: emptyClasses ? `${emptyClasses} kelas` : 'Semua kelas', text: emptyClasses ? 'belum punya asisten' : 'sudah punya asisten' }],
      },
      {
        mood: 'scan',
        bg: 'bg-aqua',
        ...DARK,
        kicker: 'Lab',
        title: 'Radius yang pas.',
        body: 'Atur titik dan radius tiap ruangan di Lokasi & radius lab. Pakai citra satelit dan zoom dekat supaya titiknya tepat di gedung.',
        facts: [{ icon: MapPin, text: 'Radius yang terlalu kecil membuat praktikan di dalam lab gagal presensi' }],
      },
      switchPage,
    ];
  }, [state, me, now, praktikanCount, asistenCount]);
}

/* ---------------------------------------------------------------- motion */

/** Page colours (the pages are bright in both themes); the backdrop blends between them while swiping. */
const HEX: Record<string, string> = {
  'bg-violet': '#6B66F0',
  'bg-coral': '#F2684D',
  'bg-mustard': '#F5C443',
  'bg-aqua': '#A6E4EF',
  'bg-sage': '#9CC4AE',
};
const BURST = ['#F2684D', '#6B66F0', '#F5C443', '#A6E4EF', '#FFFFFF', '#9CC4AE'];

/** 0 → 1 → 0 forever while `on`, eased like breathing. */
function useLoop(on: boolean, duration: number, delay = 0) {
  const v = useSharedValue(0);
  useEffect(() => {
    if (!on) return;
    v.value = withDelay(delay, withRepeat(withTiming(1, { duration, easing: Easing.inOut(Easing.sin) }), -1, true));
    return () => cancelAnimation(v);
  }, [on, duration, delay, v]);
  return v;
}

/** Steady 0 → 1 rotation progress while `on`. */
function useSpin(on: boolean, duration: number) {
  const v = useSharedValue(0);
  useEffect(() => {
    if (!on) return;
    v.value = 0;
    v.value = withRepeat(withTiming(1, { duration, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(v);
  }, [on, duration, v]);
  return v;
}

/** Moves with the swipe at its own speed (depth), fading out as its page leaves. */
function Parallax({ x, index, w, depth, children, className, style }: { x: SharedValue<number>; index: number; w: number; depth: number; children?: ReactNode; className?: string; style?: object }) {
  const st = useAnimatedStyle(() => {
    const p = x.value / w - index;
    return {
      opacity: interpolate(p, [-0.75, 0, 0.75], [0, 1, 0], Extrapolation.CLAMP),
      transform: [{ translateX: -p * w * depth }],
    };
  });
  return (
    <Animated.View className={className} style={[style, st]}>
      {children}
    </Animated.View>
  );
}

/** Rises in once its page is reached; `at` is where in the page's entrance (0–1) it starts. */
function Rise({ enter, at, children, className, style }: { enter: SharedValue<number>; at: number; children?: ReactNode; className?: string; style?: object }) {
  const st = useAnimatedStyle(() => {
    const t = interpolate(enter.value, [at, at + 0.32], [0, 1], Extrapolation.CLAMP);
    return { opacity: t, transform: [{ translateY: (1 - t) * 18 }, { scale: 0.96 + t * 0.04 }] };
  });
  return (
    <Animated.View className={className} style={[style, st]}>
      {children}
    </Animated.View>
  );
}

/** A small icon bubble that floats around Labi. */
function Orbiter({ icon, on, delay, style }: { icon: LucideIcon; on: boolean; delay: number; style: object }) {
  const bob = useLoop(on, 1700 + delay, delay);
  const st = useAnimatedStyle(() => ({
    transform: [{ translateY: interpolate(bob.value, [0, 1], [6, -8]) }, { rotate: `${interpolate(bob.value, [0, 1], [-8, 8])}deg` }],
  }));
  return (
    <Animated.View className="absolute size-11 items-center justify-center rounded-full border-2 border-[#1B1B1B] bg-white" style={[style, st]}>
      <Icon as={icon} className="size-5 text-[#1B1B1B]" strokeWidth={2.4} />
    </Animated.View>
  );
}

/** Four-point sparkle that twinkles. */
function Twinkle({ on, delay, size, style }: { on: boolean; delay: number; size: number; style: object }) {
  const t = useLoop(on, 900, delay);
  const st = useAnimatedStyle(() => ({ opacity: 0.35 + t.value * 0.65, transform: [{ scale: 0.6 + t.value * 0.5 }, { rotate: `${t.value * 45}deg` }] }));
  return (
    <Animated.View className="absolute" style={[style, st]} pointerEvents="none">
      <Icon as={Sparkle} className="text-white" size={size} fill="#FFFFFF" strokeWidth={1.5} />
    </Animated.View>
  );
}

/** A ring of dots turning slowly behind Labi. */
function DotRing({ on, size }: { on: boolean; size: number }) {
  const spin = useSpin(on, 24_000);
  const st = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value * 360}deg` }] }));
  const r = size / 2;
  return (
    <Animated.View className="absolute" style={[{ width: size, height: size }, st]} pointerEvents="none">
      {Array.from({ length: 14 }, (_, i) => {
        const a = (i / 14) * Math.PI * 2;
        const d = i % 2 ? 7 : 11;
        return <View key={i} className="absolute rounded-full bg-white/50" style={{ width: d, height: d, left: r + Math.cos(a) * r - d / 2, top: r + Math.sin(a) * r - d / 2 }} />;
      })}
    </Animated.View>
  );
}

/** Confetti from the start button when the tour ends. */
function Burst() {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withTiming(1, { duration: 650, easing: Easing.out(Easing.cubic) });
  }, [t]);
  return (
    <View className="absolute right-12 top-7" pointerEvents="none">
      {Array.from({ length: 18 }, (_, i) => (
        <Particle key={i} t={t} angle={(i / 18) * Math.PI * 2 + (i % 3) * 0.2} dist={70 + (i % 4) * 26} color={BURST[i % BURST.length]} size={i % 2 ? 9 : 13} />
      ))}
    </View>
  );
}

function Particle({ t, angle, dist, color, size }: { t: SharedValue<number>; angle: number; dist: number; color: string; size: number }) {
  const st = useAnimatedStyle(() => ({
    opacity: interpolate(t.value, [0, 0.7, 1], [1, 1, 0]),
    transform: [
      { translateX: Math.cos(angle) * dist * t.value },
      { translateY: Math.sin(angle) * dist * t.value + t.value * t.value * 30 },
      { rotate: `${t.value * 300}deg` },
      { scale: 1 - t.value * 0.4 },
    ],
  }));
  return <Animated.View className="absolute rounded-[3px]" style={[{ width: size, height: size, backgroundColor: color, borderWidth: 1.5, borderColor: '#1B1B1B' }, st]} />;
}

/** Page indicator: the active dot stretches and darkens with the swipe. */
function PageDot({ x, w, i }: { x: SharedValue<number>; w: number; i: number }) {
  const st = useAnimatedStyle(() => {
    const t = interpolate(Math.abs(x.value / w - i), [0, 1], [1, 0], Extrapolation.CLAMP);
    return { width: 10 + 22 * t, backgroundColor: interpolateColor(t, [0, 1], ['rgba(0,0,0,0.2)', '#1B1B1B']) };
  });
  return <Animated.View className="h-2.5 rounded-full" style={st} />;
}

/* ------------------------------------------------------------------ page */

function PageView({
  item,
  index,
  count,
  x,
  w,
  height,
  active,
  reduce,
  result,
  onAction,
}: {
  item: Page;
  index: number;
  count: number;
  x: SharedValue<number>;
  w: number;
  height: number;
  active: boolean;
  reduce: boolean;
  result?: string;
  onAction: () => void;
}) {
  const insets = useSafeAreaInsets();
  const wide = w >= 768;
  const art = Math.min(w * 0.42, height * 0.2, wide ? 240 : 170);
  const on = active && !reduce;

  // Entrance: 0 → 1 the first time the page is reached (stays shown after that).
  const enter = useSharedValue(reduce ? 1 : 0);
  const pop = useSharedValue(1);
  useEffect(() => {
    if (!active || reduce) return;
    if (enter.value < 1) enter.value = withTiming(1, { duration: 1100, easing: Easing.out(Easing.quad) });
    pop.value = 0.82;
    pop.value = withSpring(1, { damping: 7, stiffness: 150 });
  }, [active, reduce, enter, pop]);

  const labi = useAnimatedStyle(() => {
    const p = x.value / w - index;
    return {
      transform: [
        { translateX: interpolate(p, [-1, 0, 1], [w * 0.45, 0, -w * 0.45], Extrapolation.CLAMP) },
        { rotate: `${interpolate(p, [-1, 0, 1], [16, 0, -16], Extrapolation.CLAMP)}deg` },
        { scale: pop.value * interpolate(Math.abs(p), [0, 1], [1, 0.75], Extrapolation.CLAMP) },
      ],
    };
  });
  const blobA = useLoop(on, 5200);
  const blobB = useLoop(on, 6400, 600);
  const blobAStyle = useAnimatedStyle(() => ({ transform: [{ translateX: (x.value / w - index) * -w * 0.15 }, { translateY: blobA.value * 26 }, { scale: 1 + blobA.value * 0.06 }] }));
  const blobBStyle = useAnimatedStyle(() => ({ transform: [{ translateX: (x.value / w - index) * -w * 0.3 }, { translateY: blobB.value * -22 }] }));

  const orbit = [...new Set([...(item.facts?.map((f) => f.icon) ?? []), ...(item.action ? [item.action.icon] : []), CalendarClock, MapPin, Bell])].slice(0, 3);
  const words = item.title.split(' ');
  const facts = item.facts ?? [];

  return (
    <View className="overflow-hidden" style={{ width: w, height, paddingTop: insets.top + 68, paddingBottom: insets.bottom + 110 }}>
      <Animated.View className="absolute -right-24 top-24 size-80 rounded-full border-[40px] border-black/5" style={blobAStyle} />
      <Animated.View className="absolute -left-28 bottom-40 size-72 rounded-full border-[36px] border-white/10" style={blobBStyle} />
      <View className={cn('w-full flex-1 self-center px-6', wide ? 'max-w-4xl flex-row items-center gap-10' : 'max-w-md justify-center gap-4')}>
        <Animated.View className={cn('items-center justify-center', wide && 'w-[300px]')} style={labi}>
          <View className="items-center justify-center" style={{ width: art * 1.5, height: art * 1.3 }}>
            <DotRing on={on} size={art * 1.32} />
            <View className="items-center justify-center rounded-full bg-white/20" style={{ width: art * 1.1, height: art * 1.1 }}>
              <Mascot mood={item.mood} size={art} float={!reduce} />
            </View>
            {orbit.map((icon, i) => (
              <Orbiter
                key={i}
                icon={icon}
                on={on}
                delay={i * 350}
                style={[{ left: art * 0.02, top: art * 0.12 }, { right: art * 0.0, top: art * 0.42 }, { left: art * 0.16, bottom: art * 0.0 }][i]}
              />
            ))}
            <Twinkle on={on} delay={0} size={18} style={{ right: art * 0.22, top: 0 }} />
            <Twinkle on={on} delay={450} size={12} style={{ left: art * 0.3, top: art * 0.02 }} />
            <Twinkle on={on} delay={800} size={14} style={{ right: art * 0.12, bottom: art * 0.08 }} />
          </View>
        </Animated.View>

        <View className={cn('gap-3', wide && 'flex-1')}>
          <Parallax x={x} index={index} w={w} depth={0.1}>
            <Rise enter={enter} at={0}>
              <Text className={cn('font-mono text-xs font-bold uppercase tracking-widest', item.sub)}>
                {String(index + 1).padStart(2, '0')} / {String(count).padStart(2, '0')} · {item.kicker}
              </Text>
            </Rise>
          </Parallax>
          <Parallax x={x} index={index} w={w} depth={0.2} className="flex-row flex-wrap">
            {words.map((word, i) => (
              <Rise key={i} enter={enter} at={0.04 + i * 0.05}>
                <Text className={cn('font-display mr-[0.22em] font-extrabold uppercase', item.fg, wide ? 'text-[54px] leading-[52px]' : 'text-[36px] leading-[36px]')}>{word}</Text>
              </Rise>
            ))}
          </Parallax>
          <Parallax x={x} index={index} w={w} depth={0.3}>
            <Rise enter={enter} at={0.2}>
              <Text className={cn('text-[16px] font-medium leading-6', item.sub)}>{item.body}</Text>
            </Rise>
          </Parallax>
          {facts.length > 0 && (
            <Parallax x={x} index={index} w={w} depth={0.42}>
              <Rise enter={enter} at={0.28} className="gap-2 rounded-3xl bg-white/85 p-3.5">
                {facts.map((f, i) => (
                  <Rise key={i} enter={enter} at={0.36 + i * 0.1} className="flex-row items-start gap-2.5">
                    <View className="mt-0.5 size-7 items-center justify-center rounded-full bg-[#1B1B1B]">
                      <Icon as={f.icon} className="size-3.5 text-white" strokeWidth={2.4} />
                    </View>
                    <Text className="min-w-0 flex-1 text-[14px] leading-5 text-[#1B1B1B]">
                      {f.strong ? <Text className="text-[14px] font-bold text-[#1B1B1B]">{f.strong} </Text> : null}
                      {f.text}
                    </Text>
                  </Rise>
                ))}
              </Rise>
            </Parallax>
          )}
          {item.action && (
            <Parallax x={x} index={index} w={w} depth={0.55}>
              <Rise enter={enter} at={0.55}>
                <Pressable
                  accessibilityRole="button"
                  disabled={!!result}
                  onPress={onAction}
                  className={cn('h-12 flex-row items-center gap-2 self-start rounded-full px-5 active:scale-95 active:opacity-85', result ? 'bg-white/40' : 'bg-white')}
                >
                  <Icon as={result ? Check : item.action.icon} className="size-4 text-[#1B1B1B]" strokeWidth={2.4} />
                  <Text className="text-sm font-bold text-[#1B1B1B]">{result ?? item.action.label}</Text>
                </Pressable>
              </Rise>
            </Parallax>
          )}
        </View>
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ tour */

/**
 * The tour shown after an account's first login (and again from Profil). Pages use that account's
 * real classes, next meeting and lab; some pages ask for a permission right there.
 * Motion: the backdrop blends between page colours, layers move at different speeds while swiping,
 * Labi pops in with icons orbiting it, and each page's text rises in word by word.
 */
export function Onboarding({ onDone }: { onDone?: () => void }) {
  const me = useMe();
  const pages = usePages();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduce = useReducedMotion();
  const scroller = useRef<FlatList<Page> | null>(null);
  const x = useSharedValue(0);
  const [page, setPage] = useState(0);
  const [done, setDone] = useState<Record<number, string>>({});
  const [leaving, setLeaving] = useState(false);
  const last = page === pages.length - 1;
  const w = Math.max(width, 1);
  const wide = w >= 768;
  const current = pages[page];

  const onScroll = useAnimatedScrollHandler((e) => {
    x.value = e.contentOffset.x;
  });
  // The page counts as reached once it's more than half on screen.
  useAnimatedReaction(
    () => Math.round(x.value / w),
    (p, prev) => {
      if (p !== prev) scheduleOnRN(setPage, Math.max(0, Math.min(pages.length - 1, p)));
    },
    [w, pages.length],
  );

  const colors = pages.map((p) => HEX[p.bg] ?? '#6B66F0');
  const stops = pages.map((_, i) => i * w);
  const backdrop = useAnimatedStyle(() => ({ backgroundColor: colors.length > 1 ? interpolateColor(x.value, stops, colors) : colors[0] }));

  const out = useSharedValue(0);
  const exit = useAnimatedStyle(() => ({ opacity: 1 - out.value, transform: [{ scale: 1 + out.value * 0.06 }] }));

  const nudge = useLoop(!reduce && !leaving, 700);
  const arrow = useAnimatedStyle(() => ({ transform: [{ translateX: nudge.value * 4 }] }));

  const finish = () => {
    markOnboarded(me.nim);
    onDone?.();
  };
  const celebrate = () => {
    if (reduce) return finish();
    setLeaving(true);
    out.value = withDelay(320, withTiming(1, { duration: 380 }));
    setTimeout(finish, 720);
  };
  const go = (i: number) => {
    scroller.current?.scrollToOffset({ offset: i * w, animated: true });
    setPage(i);
  };

  return (
    <Animated.View className="flex-1" style={[backdrop, exit]}>
      <Animated.FlatList
        ref={scroller}
        data={pages}
        keyExtractor={(p) => p.kicker}
        horizontal
        pagingEnabled
        bounces={false}
        showsHorizontalScrollIndicator={false}
        getItemLayout={(_, i) => ({ length: w, offset: w * i, index: i })}
        onScroll={onScroll}
        scrollEventThrottle={16}
        renderItem={({ item, index }) => (
          <PageView
            item={item}
            index={index}
            count={pages.length}
            x={x}
            w={w}
            height={height}
            active={index === page}
            reduce={reduce}
            result={done[index]}
            onAction={() => void item.action?.run().then((msg) => msg && setDone((d) => ({ ...d, [index]: msg })))}
          />
        )}
      />

      {/* Fixed chrome on top of the pages (fixed colours: the pages are bright in both themes). */}
      <View className="absolute inset-x-0 flex-row items-center justify-between px-6" style={{ top: insets.top + 14 }} pointerEvents="box-none">
        <View className="flex-row items-center gap-2">
          <Image source={ICON} style={{ width: 30, height: 30, borderRadius: 9 }} contentFit="cover" accessibilityLabel="Logo LabSync" />
          <Text className={cn('font-display text-lg font-extrabold uppercase', current.fg)}>LabSync</Text>
        </View>
        {!last && (
          <Pressable accessibilityRole="button" onPress={finish} hitSlop={10} className="rounded-full bg-black/10 px-4 py-2 active:bg-black/20">
            <Text className={cn('text-sm font-bold', current.fg)}>Lewati</Text>
          </Pressable>
        )}
      </View>

      <View className="absolute inset-x-0 items-center" style={{ bottom: insets.bottom + 24 }} pointerEvents="box-none">
        <View className={cn('w-full flex-row items-center justify-between px-6', wide ? 'max-w-4xl' : 'max-w-md')} pointerEvents="box-none">
          <View className="flex-row items-center gap-2" accessibilityRole="progressbar" accessibilityLabel={`Halaman ${page + 1} dari ${pages.length}`}>
            {pages.map((p, i) => (
              <Pressable key={p.kicker} accessibilityRole="button" accessibilityLabel={`Ke halaman ${i + 1}`} onPress={() => go(i)} hitSlop={6}>
                <PageDot x={x} w={w} i={i} />
              </Pressable>
            ))}
          </View>
          <View>
            {leaving && <Burst />}
            <Pressable
              accessibilityRole="button"
              disabled={leaving}
              onPress={() => (last ? celebrate() : go(page + 1))}
              className="h-14 flex-row items-center gap-3 rounded-full bg-[#1B1B1B] pl-6 pr-1.5 active:scale-95 active:opacity-90"
            >
              <Animated.View key={last ? 'start' : 'next'} entering={reduce ? undefined : FadeInDown.springify().damping(14)}>
                <Text className="text-base font-bold text-white">{last ? 'Mulai' : 'Lanjut'}</Text>
              </Animated.View>
              <View className={cn('size-11 items-center justify-center rounded-full', last ? 'bg-mustard' : 'bg-coral')}>
                <Animated.View style={arrow}>
                  <Icon as={last ? Rocket : ArrowRight} className="text-on-bright size-5" strokeWidth={2.4} />
                </Animated.View>
              </View>
            </Pressable>
          </View>
        </View>
      </View>
    </Animated.View>
  );
}
