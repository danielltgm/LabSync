import { resolveLayout } from '@/data/home-layout';
import { useMe, useStore } from '@/data/store';

/** The signed-in account's Beranda layout, resolved against its role's blocks. */
export function useHomeLayout() {
  const { state } = useStore();
  const me = useMe();
  return resolveLayout(me.role, state.homePrefs[me.nim]);
}
