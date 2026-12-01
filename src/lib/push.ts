import { Platform } from 'react-native';

import { setPrefs } from '@/hooks/use-prefs';

/*
 * Device side of push notifications (Android APK; iOS builds would work the same way).
 * expo-notifications is loaded lazily and never on web, where the browser version of LabSync
 * relies on in-app notifications only.
 */

export const PUSH_SUPPORTED = Platform.OS === 'android' || Platform.OS === 'ios';
export const CHANNEL_ID = 'default';

type N = typeof import('expo-notifications');
let mod: Promise<N> | null = null;
export const notifications = () => (mod ??= import('expo-notifications'));

/** Android needs a channel before it will even show the permission prompt (Android 13+). */
export async function ensureChannel() {
  if (Platform.OS !== 'android') return;
  const Notifications = await notifications();
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: 'LabSync',
    description: 'Sesi dibuka, jadwal, izin, denda, dan pengingat',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 220, 120, 220],
    lightColor: '#F46143',
  });
}

export type PushPermission = 'granted' | 'denied' | 'undetermined';

export async function pushPermission(): Promise<PushPermission> {
  if (!PUSH_SUPPORTED) return 'denied';
  const Notifications = await notifications();
  const p = await Notifications.getPermissionsAsync();
  return p.granted ? 'granted' : p.canAskAgain ? 'undetermined' : 'denied';
}

/**
 * Asks the OS (prompt on first use) and stores the answer in prefs, which the push bridge follows
 * to register or unregister this device. Returns a short message for the UI.
 */
export async function enablePush(): Promise<{ ok: boolean; message: string }> {
  if (!PUSH_SUPPORTED) return { ok: false, message: 'Notifikasi push ada di aplikasi Android. Di web, notifikasi muncul saat LabSync dibuka.' };
  await ensureChannel();
  const Notifications = await notifications();
  const p = await Notifications.requestPermissionsAsync();
  if (p.granted) {
    setPrefs({ push: 'granted' });
    return { ok: true, message: 'Notifikasi aktif' };
  }
  setPrefs({ push: 'denied' });
  return { ok: false, message: 'Notifikasi ditolak. Izinkan di Pengaturan HP → Aplikasi → LabSync → Notifikasi.' };
}

/** FCM (Android) / APNs (iOS) token of this install, or null when not allowed. */
export async function devicePushToken(): Promise<{ token: string; platform: 'android' | 'ios' } | null> {
  if (!PUSH_SUPPORTED) return null;
  if ((await pushPermission()) !== 'granted') return null;
  await ensureChannel();
  const Notifications = await notifications();
  try {
    const t = await Notifications.getDevicePushTokenAsync();
    return typeof t.data === 'string' ? { token: t.data, platform: Platform.OS === 'ios' ? 'ios' : 'android' } : null;
  } catch {
    return null;
  }
}

const REMINDER = 'reminder:';

/**
 * Local reminders before upcoming meetings, scheduled on the phone itself (they work offline).
 * Replaces the previous set each time; at most 20, within the next 7 days.
 */
export async function scheduleReminders(items: { id: string; startsAt: number; title: string; body: string; href: string }[], minutesBefore: number) {
  if (!PUSH_SUPPORTED || (await pushPermission()) !== 'granted') return;
  const Notifications = await notifications();
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(scheduled.filter((s) => s.identifier.startsWith(REMINDER)).map((s) => Notifications.cancelScheduledNotificationAsync(s.identifier)));
  if (!minutesBefore) return;
  const now = Date.now();
  const soon = items
    .map((i) => ({ ...i, at: i.startsAt - minutesBefore * 60_000 }))
    .filter((i) => i.at > now + 30_000 && i.at < now + 7 * 24 * 3600_000)
    .sort((a, b) => a.at - b.at)
    .slice(0, 20);
  for (const i of soon) {
    await Notifications.scheduleNotificationAsync({
      identifier: `${REMINDER}${i.id}`,
      content: { title: i.title, body: i.body, data: { href: i.href } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(i.at), channelId: CHANNEL_ID },
    });
  }
}
