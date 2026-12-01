# Architecture

How LabSync's code is organized, how data moves, and where a new piece of code belongs. For the Firestore collections, rules, payments and setup, see [backend.md](backend.md). For the look, layout and screen behaviour, see [ui.md](ui.md).

## The big picture

```
            ┌──────────────────────── one codebase (Expo Router) ────────────────────────┐
            │                                                                              │
 Android APK / web  ──reads──►  Firestore (live subscriptions, limited by firestore.rules)
            │
            └──writes──►  POST /api/act { action, args }  (Vercel function)
                            └─ src/server/act.ts: verify the caller → load the documents the
                               action touches → run the shared action (src/data/actions.ts)
                               → write changes, notifications, audit entry in one transaction
                               → send push (FCM)
```

- **Reads are direct, writes are not.** The app subscribes to Firestore, and the rules limit what each account can read. Every change goes through `/api/act`, so the rules forbid nearly all client writes. The exceptions are listed in [backend.md](backend.md).
- **The business logic exists once**, in `src/data/actions.ts`. The server runs it on a draft built from Firestore, and demo mode runs the same code on in-memory sample data. This is why every screen works offline in demo mode.
- **The server keeps the clock.** Check-in windows, lateness, QR codes and payment status are decided on the server with the server's time (`/api/time` syncs the app's clock offset).

## Folders

| Path | What lives there | Rule of thumb |
| --- | --- | --- |
| `src/app/` | Routes only (Expo Router). `(app)/(tabs)/` holds the tab screens, `(app)/…` the pushed screens, `login.tsx` the sign-in screen, and `api/…+api.ts` the server routes. | Every file is a route. Keep components, hooks and helpers out of this folder. |
| `src/components/app/` | LabSync components: `screen.tsx` (page shell), `primitives.tsx` (cards, rows, stat tiles), `status.tsx` (pills, tones), plus feature pieces such as `check-in-panel`, `fines`, `qr-panel` and `onboarding`. | A component used by more than one screen, or a large part of one screen. |
| `src/components/ui/` | Base components from [React Native Reusables](https://reactnativereusables.com) (shadcn for RN): button, dialog, input, switch, text… | Copied in, not installed. Add more with `npx @react-native-reusables/cli@latest add <name> --styling-library uniwind`. Only the ones in use are kept. |
| `src/components/map/` | The lab map. `lab-map.web.tsx` uses Leaflet; native uses Leaflet in a WebView (no Google Maps key needed). | |
| `src/config/` | `features.ts`: switches for whole features. | |
| `src/data/` | The app's state and rules: `types.ts` (every record type), `actions.ts` (every change), `selectors.ts` (derived views), `store.tsx` (provider, Firebase and demo backends), `live.ts` / `use-live.ts` (Firestore subscriptions), `demo-seed.ts` (sample data), and per-domain helpers (`fines`, `audit`, `nav`, `home-layout`, `quiz`, `reviews`). | Shared by app and server: no React Native imports outside `store.tsx` and `use-live.ts`. |
| `src/server/` | Server-only code: `act.ts`, `payments.ts` (Midtrans), `push.ts` (FCM), `auth-routes.ts`, `classify-leave.ts` (Gemini), `firebase-admin.ts`. | Imported only from `src/app/api/`. Never from a screen: it uses Node and the admin key. |
| `src/lib/` | Small, framework-light helpers: formatting, geo, attendance rules, export to Excel, sharing, class themes, push setup, the sentiment model. | |
| `src/hooks/` | React hooks: `use-now` (server-synced clock), `use-layout` (breakpoints), `use-prefs` (device preferences), `use-theme`, `use-location`. | |
| `src/widgets/` | Android home-screen widgets (`react-native-android-widget`): data, drawing, preview, and the background task. | Platform files: `*.android.ts(x)` is the real thing, and the plain file is the web/iOS stand-in. |
| `src/firebase/` | Firebase client setup (multi-account slots, persistence) and the keyword leave classifier. | |
| `scripts/` | Node tools run with `npx tsx`: Firestore seed and inspect, live rule checks, and the mascot cutter (Python). | |
| `api/index.js` | The Vercel entry that serves the exported API routes from `dist/server`. | |

Platform-specific files follow Metro's suffixes: `foo.native.ts` (Android and iOS), `foo.android.ts`, `foo.web.tsx`, with the plain `foo.ts` as the fallback. Import them without the suffix.

## Data flow in detail

### Reading

`store.tsx` holds one `DemoState`-shaped object, the same shape in demo and live mode.

- **Base subscriptions** (`baseSpecs` in `store.tsx`): what the signed-in account always needs. That covers its own records, its classes, open sessions, notifications, and, for staff, the records of the classes they teach.
- **Screen subscriptions** (`use-live.ts`): `useWatch`, `useClassScope`, `useDocs`, `usePaged` and `useCount` load extra data while a screen is open and release it when the screen closes. The koordinator, for example, loads one class's records only on that class's page.
- Components read with `useStore()` / `useMe()` and derive views with the selectors in `selectors.ts`.

### Writing

1. A screen calls an action from the store: `const { submitLeave } = useStore(); await submitLeave({ … })`.
2. In live mode, the store POSTs `{ action, args }` to `/api/act` with the Firebase ID token. In demo mode, it runs the action on its memory copy.
3. `src/server/act.ts` checks who may run the action (praktikan actions, staff of the class, or koordinator only), loads the documents it touches, runs it, and writes back only what changed.
4. The app sees the result through its subscriptions; it never patches its own copy.

### Adding a new action

1. Add its signature to `ActionSignatures` and its body to `createActions` in `src/data/actions.ts`. The body gets a `draft` state, changes it, and may call `notify(…)` and `record(…)` (audit log).
2. In `src/server/act.ts`, tell the loader which documents the action needs (a `case` in `resolvePlan`), and add the action to `STUDENT_ACTIONS` or `ADMIN_ACTIONS` if it isn't a plain staff action.
3. Add it to the `names` list in `FirebaseStoreProvider` (`store.tsx`), the actions the app forwards to `/api/act`.
4. If it writes a new collection, update `firestore.rules` and [backend.md](backend.md).

## Feature switches

`src/config/features.ts` turns whole features on or off (grades, quizzes and reviews are off). A switched-off feature:

- disappears from the UI (screens check `FEATURES.x` around their sections, tabs and home blocks),
- has its routes behind `Stack.Protected` in `src/app/(app)/_layout.tsx`,
- costs no Firestore reads (its collections are filtered out of the subscriptions),
- is refused by the server (`FEATURE_ACTIONS` in `act.ts`) and sends no notifications.

Switch one on locally with `EXPO_PUBLIC_FEATURE_*=1` in `.env.local` (see the file for the names). For a new optional feature, add a flag there, list its collections, and guard its entry points the same way.

## On-device sentiment

The izin and review tone (`positif` / `netral` / `negatif`) comes from a small TF-IDF + linear model in `src/lib/sentiment/` (plain JS and a 280 kB JSON file, no network). On Android it runs on the phone (`device.native.ts`) and the label is sent with the action. On web the model isn't bundled, so the server reads the tone instead. The label is a hint for people, never a decision.

## Styling

- [Uniwind](https://uniwind.dev) (Tailwind v4 for React Native) with `className`. Theme tokens (light and dark) are in `src/global.css`, and raw hex values for maps, QR and widgets are in `src/lib/theme.ts`.
- Fonts: Barlow Condensed (`font-display`, titles in caps), Space Grotesk (`font-sans`, body) and Space Mono (`font-mono`, chips and times).
- Build pages from `Screen`, `PageHeader` and `Section` (`components/app/screen.tsx`) and the pieces in `primitives.tsx`, so spacing and the tablet layout stay consistent. More in [ui.md](ui.md).

## Checks

There is no automated test suite yet. Before a PR, run `npm run check` (ESLint, including import order, plus TypeScript), then click through the flow you changed in demo mode on web and, for native features (widgets, push, camera, location), on an APK or development build.
