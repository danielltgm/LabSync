import { router, type Href } from 'expo-router';
import { useEffect, useEffectEvent, useMemo, useRef } from 'react';
import { AppState } from 'react-native';

import { attends, sessionsForUser } from '@/data/selectors';
import { useMe, useStore } from '@/data/store';
import { setPrefs, usePrefs } from '@/hooks/use-prefs';
import { formatTime } from '@/lib/format';
import { devicePushToken, ensureChannel, notifications, pushPermission, PUSH_SUPPORTED, scheduleReminders } from '@/lib/push';

/**
 * Keeps this phone's push setup in line with the signed-in accounts and the Profil switches:
 * registers the FCM token for every account (and removes it when push is switched off), sends the
 * per-kind preferences, schedules local reminders, and opens the right screen when a notification
 * is tapped (switching account first when it belongs to another account on this phone).
 * Renders nothing; does nothing on web.
 */
export function PushBridge() {
  const { state, accounts, demo, syncPushDevice, savePushPrefs, switchAccount } = useStore();
  const me = useMe();
  const prefs = usePrefs();
  const enabled = prefs.push === 'granted';
  const accountKey = accounts.map((a) => a.nim).join(',');

  // How notifications show while LabSync is open: no banner (the in-app toast already shows it),
  // but they still land in the notification list.
  useEffect(() => {
    if (!PUSH_SUPPORTED) return;
    void notifications().then((Notifications) =>
      Notifications.setNotificationHandler({
        handleNotification: async () => {
          const background = AppState.currentState !== 'active';
          return { shouldShowBanner: background, shouldShowList: true, shouldPlaySound: background, shouldSetBadge: false };
        },
      }),
    );
    void ensureChannel();
  }, []);

  // The OS answer wins: a permission revoked in Settings turns the switch off, and an old
  // "granted" preference from before real push asks the OS once.
  useEffect(() => {
    if (!PUSH_SUPPORTED || demo) return;
    void pushPermission().then(async (p) => {
      if (p === 'granted' && prefs.push !== 'granted') setPrefs({ push: 'granted' });
      else if (p === 'denied' && prefs.push === 'granted') setPrefs({ push: 'denied' });
      else if (p === 'undetermined' && prefs.push === 'granted') {
        const { enablePush } = await import('@/lib/push');
        await enablePush();
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo]);

  // Register (or unregister) this device for every account on it.
  const wasEnabled = useRef<boolean | null>(null);
  useEffect(() => {
    if (!PUSH_SUPPORTED || demo) return;
    const prev = wasEnabled.current;
    wasEnabled.current = enabled;
    void (async () => {
      if (enabled) {
        const dev = await devicePushToken();
        if (dev) await syncPushDevice(dev, true);
      } else if (prev) {
        // Switched off: the token is still readable while the OS permission stands.
        const Notifications = await notifications();
        const t = await Notifications.getDevicePushTokenAsync().catch(() => null);
        if (t && typeof t.data === 'string') await syncPushDevice({ token: t.data, platform: 'android' }, false);
      }
    })();
  }, [enabled, accountKey, demo, syncPushDevice]);

  // A refreshed FCM token replaces the old one.
  const onToken = useEffectEvent((token: string) => {
    if (enabled) void syncPushDevice({ token, platform: 'android' }, true);
  });
  useEffect(() => {
    if (!PUSH_SUPPORTED || demo) return;
    let sub: { remove: () => void } | undefined;
    void notifications().then((Notifications) => {
      sub = Notifications.addPushTokenListener((t) => typeof t.data === 'string' && onToken(t.data));
    });
    return () => sub?.remove();
  }, [demo]);

  // Per-kind preferences live on the account, so the server knows whom not to ping.
  const sentPrefs = useRef('');
  useEffect(() => {
    if (!PUSH_SUPPORTED || demo) return;
    const p = { sessionOpened: prefs.notifySessionOpened, schedule: prefs.notifySchedule, leave: prefs.notifyLeave, payment: prefs.notifyPayment };
    const key = `${me.nim}:${JSON.stringify(p)}`;
    if (key === sentPrefs.current) return;
    sentPrefs.current = key;
    void savePushPrefs(p);
  }, [prefs.notifySessionOpened, prefs.notifySchedule, prefs.notifyLeave, prefs.notifyPayment, me.nim, demo, savePushPrefs]);

  // Local reminders before this account's upcoming meetings.
  const upcoming = useMemo(
    () =>
      sessionsForUser(state, me)
        // Only meetings this account runs or takes (not every class a koordinator has loaded).
        .filter((s) => (s.status === 'TERJADWAL' || s.status === 'DIBUKA') && (attends(me, s.cls) || s.cls.assistantNims.includes(me.nim)))
        .map((s) => ({
          id: s.id,
          startsAt: s.startsAt,
          title: `${s.course.name} P${s.meetingNo} sebentar lagi`,
          body: `${formatTime(s.startsAt)} di ${s.lab.name}. ${attends(me, s.cls) ? 'Siapkan presensi.' : 'Jangan lupa buka sesi.'}`,
          href: `/sesi/${s.id}`,
        })),
    [state, me],
  );
  const reminderKey = `${prefs.reminderMin}:${enabled}:${upcoming.map((u) => `${u.id}@${u.startsAt}`).join('|')}`;
  useEffect(() => {
    if (!PUSH_SUPPORTED) return;
    void scheduleReminders(enabled ? upcoming : [], enabled ? prefs.reminderMin : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reminderKey]);

  // Taps: open the notification's screen, as the right account.
  const open = useEffectEvent(async (data: Record<string, unknown> | undefined) => {
    const href = typeof data?.href === 'string' ? data.href : '/notifikasi';
    const nim = typeof data?.nim === 'string' ? data.nim : undefined;
    if (nim && nim !== me.nim && accounts.some((a) => a.nim === nim)) {
      await switchAccount(nim);
      return; // the switch reloads the app at Beranda; the notification is in its list
    }
    router.push(href as Href);
  });
  useEffect(() => {
    if (!PUSH_SUPPORTED) return;
    let sub: { remove: () => void } | undefined;
    let alive = true;
    void notifications().then(async (Notifications) => {
      // Cold start from a notification.
      const last = await Notifications.getLastNotificationResponseAsync().catch(() => null);
      if (alive && last) {
        await Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
        void open(last.notification.request.content.data as Record<string, unknown>);
      }
      sub = Notifications.addNotificationResponseReceivedListener((r) => void open(r.notification.request.content.data as Record<string, unknown>));
    });
    return () => {
      alive = false;
      sub?.remove();
    };
  }, []);

  return null;
}
