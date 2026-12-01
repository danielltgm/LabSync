import { deleteApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore, type Firestore } from 'firebase/firestore';

import { createAuth } from './persistence';

const useEmulators = process.env.EXPO_PUBLIC_FIREBASE_EMULATORS === 'true';
const emulatorHost = process.env.EXPO_PUBLIC_FIREBASE_EMULATOR_HOST || '127.0.0.1';

const config = useEmulators ? {
  apiKey: 'demo-labsync',
  authDomain: 'demo-labsync.firebaseapp.com',
  projectId: 'demo-labsync',
  appId: 'demo-labsync',
} : {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
};

/** Firebase keys are present in this build. */
export const firebaseConfigured = !Object.values(config).some((value) => !value?.trim());

/** The slot of accounts signed in before multi-account existed (the default Firebase app). */
export const DEFAULT_SLOT = '[DEFAULT]';

export interface FirebaseSlot {
  name: string;
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
}

/*
 * Multi-account: every signed-in account lives in its own named Firebase app ("slot"). Auth keeps
 * a separate persisted session per app name, so several accounts stay signed in at once and
 * switching is just reading another slot. Only the active slot has Firestore listeners.
 */
const slots = new Map<string, FirebaseSlot>();

export function firebaseSlot(name: string): FirebaseSlot | null {
  if (!firebaseConfigured) return null;
  const cached = slots.get(name);
  if (cached) return cached;
  // Fast refresh keeps apps alive across module reloads; reuse them instead of initializing twice.
  const existing = getApps().find((a) => a.name === name);
  const app = existing ?? (name === DEFAULT_SLOT ? initializeApp(config) : initializeApp(config, name));
  const auth = existing ? getAuth(app) : createAuth(app);
  const db = getFirestore(app);
  if (useEmulators && !existing) {
    connectAuthEmulator(auth, `http://${emulatorHost}:9099`, { disableWarnings: true });
    connectFirestoreEmulator(db, emulatorHost, 8080);
  }
  const slot = { name, app, auth, db };
  slots.set(name, slot);
  return slot;
}

/** A new, empty slot name for adding another account. */
export const newSlotName = () => `acct-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Frees a slot after its account signed out. The default app stays (it can't be recreated cleanly). */
export async function dropSlot(name: string) {
  const slot = slots.get(name);
  if (!slot || name === DEFAULT_SLOT) return;
  slots.delete(name);
  await deleteApp(slot.app).catch(() => undefined);
}
