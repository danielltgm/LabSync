import { router } from 'expo-router';
import { useCallback, useState } from 'react';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Text } from '@/components/ui/text';
import { useMe } from '@/data/store';

export const ASLAB_ONLY_TITLE = 'Hanya aslab yang bisa membuat pertemuan baru';
export const ASLAB_ONLY_BODY =
  'Asprak tetap bisa memindah jadwal pertemuan yang sudah ada: buka pertemuannya, lalu ketuk Ubah pertemuan. Butuh pertemuan tambahan? Minta aslab membuatnya.';

/**
 * "Pertemuan baru" buttons. New meetings are the aslab's; an asprak who taps one is told so
 * (and how to move a meeting instead) rather than landing on a form the server would refuse.
 */
export function useNewSession() {
  const me = useMe();
  const [open, setOpen] = useState(false);
  const start = useCallback(
    (classId?: string) => {
      if (me.role !== 'SUPERADMIN') return setOpen(true);
      router.push(classId ? { pathname: '/sesi/baru', params: { kelas: classId } } : '/sesi/baru');
    },
    [me.role],
  );
  const dialog = (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogContent className="w-[92vw] max-w-sm rounded-3xl">
        <AlertDialogHeader>
          <AlertDialogTitle>{ASLAB_ONLY_TITLE}</AlertDialogTitle>
          <AlertDialogDescription>{ASLAB_ONLY_BODY}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="rounded-xl" onPress={() => router.push('/jadwal')}>
            <Text>Lihat jadwal</Text>
          </AlertDialogCancel>
          <AlertDialogAction className="rounded-xl">
            <Text>Mengerti</Text>
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
  return { start, dialog };
}
