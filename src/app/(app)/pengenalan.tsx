import { router } from 'expo-router';

import { Onboarding } from '@/components/app/onboarding';

/** The first-launch tour again, opened from Profil. */
export default function TourScreen() {
  return <Onboarding onDone={() => (router.canGoBack() ? router.back() : router.replace('/'))} />;
}
