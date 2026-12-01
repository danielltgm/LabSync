import { Eye, EyeOff, KeyRound } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Icon } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Text } from '@/components/ui/text';
import { useStore } from '@/data/store';

const ERRORS: Record<string, string> = {
  wrong_password: 'Password lama salah.',
  weak_password: 'Password baru minimal 8 karakter.',
  too_many_attempts: 'Terlalu banyak percobaan. Coba lagi beberapa menit lagi.',
  no_email: 'Akun ini belum punya email. Minta aslab mengisinya dulu.',
  unauthenticated: 'Sesi login habis. Masuk lagi.',
};

/** Change the signed-in account's password: the current one first, then the new one twice. */
export function ChangePasswordDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { changePassword, toast } = useStore();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const close = (o: boolean) => {
    if (!o) {
      setCurrent('');
      setNext('');
      setAgain('');
      setError('');
      setShow(false);
    }
    onOpenChange(o);
  };
  const problem = next && next.length < 8 ? 'Minimal 8 karakter.' : again && again !== next ? 'Ulangi password baru dengan sama persis.' : next && next === current ? 'Password baru harus beda dari yang lama.' : '';
  const ready = !!current && next.length >= 8 && again === next && next !== current && !busy;

  const submit = async () => {
    if (!ready) return;
    setBusy(true);
    setError('');
    try {
      await changePassword(current, next);
      close(false);
      toast({ title: 'Password diganti', body: 'Pakai password baru saat masuk berikutnya.', tone: 'success' });
    } catch (e) {
      setError(ERRORS[e instanceof Error ? e.message : ''] ?? 'Gagal mengganti password. Coba lagi.');
    } finally {
      setBusy(false);
    }
  };

  const field = (label: string, value: string, onChange: (v: string) => void, autoComplete: 'current-password' | 'new-password') => (
    <View className="gap-1.5">
      <Label>{label}</Label>
      <Input value={value} onChangeText={onChange} secureTextEntry={!show} autoCapitalize="none" autoComplete={autoComplete} onSubmitEditing={submit} />
    </View>
  );

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="w-[94vw] max-w-sm gap-4 rounded-3xl">
        <DialogHeader>
          <DialogTitle>Ubah password</DialogTitle>
          <DialogDescription>Masukkan password lama untuk memastikan ini kamu. Akun lain di perangkat ini tidak terpengaruh.</DialogDescription>
        </DialogHeader>
        {field('Password lama', current, setCurrent, 'current-password')}
        {field('Password baru', next, setNext, 'new-password')}
        {field('Ulangi password baru', again, setAgain, 'new-password')}
        <Pressable accessibilityRole="button" onPress={() => setShow(!show)} className="flex-row items-center gap-2 self-start active:opacity-60">
          <Icon as={show ? EyeOff : Eye} className="text-muted-foreground size-4" />
          <Text className="text-muted-foreground text-sm">{show ? 'Sembunyikan' : 'Tampilkan'} password</Text>
        </Pressable>
        {!!(error || problem) && <Text className="text-destructive text-sm">{error || problem}</Text>}
        <DialogFooter>
          <Button className="h-12 rounded-2xl" disabled={!ready} onPress={submit}>
            <Icon as={KeyRound} className="text-primary-foreground size-4" />
            <Text>{busy ? 'Menyimpan…' : 'Simpan password baru'}</Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
