import { router } from 'expo-router';
import { ArrowLeftRight, Bell } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { AccountSwitcher } from '@/components/app/account-switcher';
import { ROLE_STYLE, RoleBadges } from '@/components/app/nav-customizer';
import { Avatar } from '@/components/app/primitives';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { useMe, useMyRoles, useStore, useUnreadCount } from '@/data/store';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';

function greeting(now: number) {
  const h = new Date(now).getHours();
  if (h < 11) return 'Selamat pagi';
  if (h < 15) return 'Selamat siang';
  if (h < 18) return 'Selamat sore';
  return 'Selamat malam';
}

export function HomeHeader({ now }: { now: number }) {
  const me = useMe();
  const roles = useMyRoles();
  const unread = useUnreadCount();
  const { accounts } = useStore();
  const [switching, setSwitching] = useState(false);
  const first = me.name.replace(/^Dr\.\s*/, '').split(' ')[0];
  return (
    <View className="flex-row items-center gap-3">
      {/* Avatar, swap badge and switcher in one box: as separate row items each added its own gap. */}
      <View>
        {/* Tap: profile. Long-press, or the swap badge when several accounts are signed in: switch account. */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Profil dan pengaturan"
          accessibilityHint="Tekan lama untuk ganti akun"
          onPress={() => router.push('/profil')}
          onLongPress={() => setSwitching(true)}
          className="active:opacity-80"
        >
          {/* Ring in the role colour: praktikan coral, asisten violet, koordinator mustard. */}
          <View className={cn('rounded-full border-[3px] p-0.5', ROLE_STYLE[me.role].ring)}>
            <Avatar name={me.name} size="md" />
          </View>
        </Pressable>
        {accounts.length > 1 && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Ganti akun, ${accounts.length} akun di perangkat ini`}
            onPress={() => setSwitching(true)}
            hitSlop={8}
            className="bg-mustard border-background absolute left-9 top-8 size-6 items-center justify-center rounded-full border-2 active:opacity-80"
          >
            <Icon as={ArrowLeftRight} className="text-on-bright size-3" strokeWidth={3} />
          </Pressable>
        )}
        <AccountSwitcher open={switching} onOpenChange={setSwitching} />
      </View>
      <View className="min-w-0 flex-1">
        <View className="mb-0.5 flex-row items-center gap-2">
          <RoleBadges roles={roles} size="sm" />
          {roles.length === 1 && (
            <Text className="text-muted-foreground min-w-0 flex-1 font-mono text-[11px] font-bold uppercase" numberOfLines={1}>
              {formatDate(now, { weekday: true, short: true })}
            </Text>
          )}
        </View>
        {/* Greeting on its own small line so the name gets the whole width (it used to be cut to "…").
            With two role pills the date moves here, next to the greeting. */}
        <Text className="text-muted-foreground text-[13px] font-semibold leading-4" numberOfLines={1}>
          {greeting(now)}
          {roles.length > 1 ? ` · ${formatDate(now, { weekday: true, short: true })}` : ','}
        </Text>
        <Text className="font-display text-[26px] font-extrabold uppercase leading-7" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
          {first}!
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Notifikasi, ${unread} belum dibaca`}
        onPress={() => router.push('/notifikasi')}
        className="bg-card active:bg-accent size-12 items-center justify-center rounded-full"
      >
        <Icon as={Bell} className="size-5" strokeWidth={2.4} />
        {unread > 0 && (
          <View className="bg-coral border-background absolute -right-1 -top-1 min-w-6 items-center rounded-full border-2 px-1">
            <Text className="text-on-bright font-mono text-[11px] font-bold">{unread > 9 ? '9+' : unread}</Text>
          </View>
        )}
      </Pressable>
    </View>
  );
}
