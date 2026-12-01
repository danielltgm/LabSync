import { useEffect, useRef } from 'react';

import { AUTO_CLOSE_MS } from '@/data/actions';
import { sessionsForUser } from '@/data/selectors';
import { useMe, useStore } from '@/data/store';
import { useNow } from '@/hooks/use-now';

/**
 * Closes sessions nobody closed: once a session is 15 minutes past its end time, the first
 * signed-in member of the class who has LabSync open asks the server to close it (the server
 * checks the time itself, so an early or repeated call does nothing). Staff go first; students
 * wait a few random seconds so a whole class doesn't call at once. Renders nothing.
 */
export function SessionExpiry() {
  const { state, expireSession, demo } = useStore();
  const me = useMe();
  const now = useNow(30_000);
  const asked = useRef(new Set<string>());
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const due = sessionsForUser(state, me)
    .filter((s) => s.status === 'DIBUKA' && now >= s.endsAt + AUTO_CLOSE_MS)
    .map((s) => s.id);
  // Re-checked every minute: a call the server turned down (clock a bit off) is tried again.
  const key = due.length ? `${due.join(',')}@${Math.floor(now / 60_000)}` : '';

  useEffect(() => {
    if (!key) return;
    const ids = key.split('@')[0].split(',').filter((id) => !asked.current.has(id));
    if (!ids.length) return;
    ids.forEach((id) => asked.current.add(id));
    const delay = demo || me.role !== 'PRAKTIKAN' ? 0 : 2000 + Math.random() * 18_000;
    timers.current.push(
      setTimeout(() => {
        for (const id of ids) {
          void Promise.resolve(expireSession(id))
            .then((closed) => !closed && asked.current.delete(id))
            .catch(() => undefined); // already shown as a toast; not retried, someone else will close it
        }
      }, delay),
    );
  }, [key, demo, me.role, expireSession]);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  return null;
}
