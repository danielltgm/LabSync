import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';

import { useStore } from '@/data/store';

import { buildWidgetData, saveWidgetData } from './data';
import { useWidgetPrefs } from './prefs';
import { refreshWidgets } from './sync';

/**
 * Keeps the Android home-screen widgets in step with the app: whenever this account's meetings,
 * attendance, fines, or widget preferences change (and when the app comes to the foreground),
 * the snapshot is saved and the widgets redrawn. Signing out clears it.
 */
export function WidgetSync() {
  const { state, me, ready } = useStore();
  const prefs = useWidgetPrefs();
  const last = useRef('');

  useEffect(() => {
    if (Platform.OS !== 'android' || !ready) return;
    const t = setTimeout(() => {
      const data = me ? buildWidgetData(state, me) : null;
      const key = JSON.stringify({ data: data ? { ...data, updatedAt: 0 } : null, prefs });
      if (key === last.current) return;
      last.current = key;
      void saveWidgetData(data).then(refreshWidgets).catch(() => undefined);
    }, 600);
    return () => clearTimeout(t);
  }, [state, me, ready, prefs]);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = AppState.addEventListener('change', (s) => s === 'active' && void refreshWidgets());
    return () => sub.remove();
  }, []);

  return null;
}
