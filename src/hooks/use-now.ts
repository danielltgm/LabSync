import { useEffect, useState } from 'react';

/**
 * Ticking clock. In production this is server time: Date.now() + offset measured
 * against the API's Date header, so a wrong phone clock cannot open a window.
 */
export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now() + serverOffsetMs);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() + serverOffsetMs), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** Measured drift between this device and the server. Demo: none. */
export let serverOffsetMs = 0;

export function setServerOffset(ms: number) {
  serverOffsetMs = ms;
}

/**
 * Measures the device clock against GET /api/time. Half the round trip is assumed to be the
 * one-way delay; a slow or failed request keeps the previous offset.
 */
export async function syncServerClock(apiBase: string) {
  try {
    const sent = Date.now();
    const res = await fetch(`${apiBase}/api/time`, { cache: 'no-store' });
    const received = Date.now();
    if (!res.ok || received - sent > 5000) return;
    const { now } = (await res.json()) as { now?: number };
    if (typeof now === 'number' && Number.isFinite(now)) setServerOffset(now - (sent + received) / 2);
  } catch {
    // Offline: keep counting with the last known offset.
  }
}
