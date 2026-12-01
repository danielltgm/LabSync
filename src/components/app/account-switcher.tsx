import { router } from 'expo-router';
import { Check, LogOut, UserPlus } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { ConfirmDialog } from '@/components/app/confirm';
import { RoleBadges } from '@/components/app/nav-customizer';
import { Avatar, IconTile, ListRow, RowDivider, RowGroup } from '@/components/app/primitives';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { useStore, type SavedAccount } from '@/data/store';
import { cn } from '@/lib/utils';

/** One account on this device. The current one shows a check; the others switch on tap. */
export function AccountRow({ account, current, onPress }: { account: SavedAccount; current?: boolean; onPress?: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={current ? `${account.name}, sedang dipakai` : `Ganti ke ${account.name}`}
      accessibilityState={{ selected: !!current }}
      disabled={current || !onPress}
      onPress={onPress}
      className={cn('min-h-16 flex-row items-center gap-3 px-4 py-3', !current && 'active:bg-accent')}
    >
      <Avatar name={account.name} size="md" />
      <View className="min-w-0 flex-1 gap-1">
        <Text className="text-[15px] font-semibold" numberOfLines={1}>
          {account.name}
        </Text>
        <View className="flex-row flex-wrap items-center gap-x-2 gap-y-1">
          <RoleBadges roles={account.roles ?? [account.role]} size="sm" />
          <Text className="text-muted-foreground font-mono text-[11px]" numberOfLines={1}>
            {account.nim}
          </Text>
        </View>
      </View>
      {current && (
        <View className="bg-success size-7 items-center justify-center rounded-full">
          <Icon as={Check} className="text-on-bright size-4" strokeWidth={3} />
        </View>
      )}
    </Pressable>
  );
}

/** Opens another signed-in account. Demo switches in place, so it goes back to Beranda itself. */
export function useSwitchAccount() {
  const { switchAccount, demo, toast } = useStore();
  return async (account: SavedAccount) => {
    await switchAccount(account.nim);
    if (demo) router.replace('/');
    toast({ title: `Masuk sebagai ${account.name.split(' ')[0]}`, tone: 'success' });
  };
}

/** The list of accounts on this device, with "Tambah akun". Used in the switcher and on Profil. */
export function AccountList({ onDone }: { onDone?: () => void }) {
  const { accounts, me, addAccount } = useStore();
  const switchTo = useSwitchAccount();
  // The current account first, then the rest in the order they were added.
  const current = accounts.find((a) => a.nim === me?.nim);
  const others = accounts.filter((a) => a.nim !== me?.nim);
  return (
    <RowGroup>
      {current && <AccountRow account={current} current />}
      {others.map((a) => (
        <View key={a.slot}>
          <RowDivider />
          <AccountRow
            account={a}
            onPress={() => {
              onDone?.();
              void switchTo(a);
            }}
          />
        </View>
      ))}
      <RowDivider />
      <ListRow
        title="Tambah akun"
        subtitle="Akun yang sekarang tetap masuk"
        leading={<IconTile icon={UserPlus} tone="brand" size="sm" />}
        onPress={() => {
          onDone?.();
          addAccount();
        }}
      />
    </RowGroup>
  );
}

/** "Ganti akun" sheet: every account signed in here, one tap to switch, no password. */
export function AccountSwitcher({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { accounts, logoutAll } = useStore();
  const [confirmAll, setConfirmAll] = useState(false);
  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="w-[92vw] max-w-sm gap-4 rounded-3xl">
          <DialogHeader>
            <DialogTitle>Ganti akun</DialogTitle>
            <DialogDescription>Semua akun di bawah sudah masuk di perangkat ini. Ketuk untuk pindah, tanpa kata sandi.</DialogDescription>
          </DialogHeader>
          <AccountList onDone={() => onOpenChange(false)} />
          {accounts.length > 1 && (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                onOpenChange(false);
                setConfirmAll(true);
              }}
              className="flex-row items-center justify-center gap-2 py-1 active:opacity-70"
            >
              <Icon as={LogOut} className="text-destructive size-4" />
              <Text className="text-destructive text-sm font-semibold">Keluar dari semua akun</Text>
            </Pressable>
          )}
        </DialogContent>
      </Dialog>
      <LogoutAllDialog open={confirmAll} onOpenChange={setConfirmAll} onConfirm={() => void logoutAll()} count={accounts.length} />
    </>
  );
}

export function LogoutAllDialog({ open, onOpenChange, onConfirm, count }: { open: boolean; onOpenChange: (o: boolean) => void; onConfirm: () => void; count: number }) {
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Keluar dari semua akun?"
      body={`${count} akun di perangkat ini akan keluar. Untuk masuk lagi perlu NIM/email dan kata sandi masing-masing.`}
      confirmLabel="Keluar semua"
      destructive
      onConfirm={onConfirm}
    />
  );
}
