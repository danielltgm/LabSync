import { Image } from 'expo-image';
import { ActivityIndicator, View } from 'react-native';

import { Text } from '@/components/ui/text';

// Shown while fonts and the demo store load, right after the native splash. Same art, size and
// background as the splash (app.json, expo-splash-screen) so the handoff doesn't jump.
// Rendered on the server and on first client paint, so it avoids icons whose
// colors only resolve on the client (prevents hydration mismatches on web).
/** `label`: what's happening, e.g. while switching accounts (only ever set on the client). */
export function BootScreen({ label }: { label?: string }) {
  return (
    <View className="bg-background flex-1 items-center justify-center">
      <Image source={require('../../../assets/images/splash-icon.png')} style={{ width: 200, height: 223 }} contentFit="contain" />
      <View className="absolute bottom-24 items-center gap-3">
        <ActivityIndicator />
        {!!label && <Text className="text-muted-foreground text-sm font-semibold">{label}</Text>}
      </View>
    </View>
  );
}
