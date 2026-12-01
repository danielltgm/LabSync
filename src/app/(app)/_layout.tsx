import { Stack } from 'expo-router';
import { View } from 'react-native';

import { Onboarding, useOnboarded } from '@/components/app/onboarding';
import { PushBridge } from '@/components/app/push-bridge';
import { SessionExpiry } from '@/components/app/session-expiry';
import { FEATURES } from '@/config/features';
import { useMe } from '@/data/store';

export default function AppLayout() {
  const me = useMe();
  // Each account sees its own tour once, right after its first login on this device.
  const onboarded = useOnboarded(me.nim);
  if (onboarded === null) return <View className="bg-background flex-1" />;
  if (!onboarded) return <Onboarding />;
  return (
    <>
      <PushBridge />
      <SessionExpiry />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="izin/baru" options={{ presentation: 'modal' }} />
        <Stack.Screen name="scan" options={{ presentation: 'fullScreenModal', animation: 'fade' }} />
        <Stack.Screen name="pengenalan" options={{ presentation: 'fullScreenModal', animation: 'fade' }} />
        {/* Features switched off in src/config/features.ts: their routes redirect to Beranda. */}
        <Stack.Protected guard={FEATURES.quizzes}>
          <Stack.Screen name="kuis/baru" />
          <Stack.Screen name="kuis/[id]/index" />
          <Stack.Screen name="kuis/[id]/edit" />
          {/* Locked quiz: no swipe-back; the screen asks to submit instead. */}
          <Stack.Screen name="kuis/[id]/kerjakan" options={{ gestureEnabled: false, animation: 'fade' }} />
        </Stack.Protected>
      </Stack>
    </>
  );
}
