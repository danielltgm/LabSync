# Backend (Firebase + Vercel)

Firebase project `labsync-sprint2-dev` (Firestore in `asia-southeast2`, Auth email/password). The API runs as Vercel functions from the same Expo codebase. For how the code is organized, see [architecture.md](architecture.md).

## How it fits together

```
app (Expo, web + Android)
  reads   ── Firestore realtime subscriptions, scoped by firestore.rules
  writes  ── POST /api/act  { action, args }  + Firebase ID token
             └─ src/server/act.ts (Vercel function, firebase-admin)
                  load the docs the action touches → run shared logic (src/data/actions.ts)
                  → write changes + notifications + audit entry, in one transaction
  auth    ── email: Firebase directly · NIM: POST /api/auth/login → custom token
             register (praktikan): POST /api/auth/register
  other   ── GET /api/time (server clock) · POST /api/push (register a device for FCM)
             POST /api/pay, /api/pay/finish, /api/midtrans/notify (fines, see below)
```

- The business logic lives once, in `src/data/actions.ts` (`(...args) => (draft) => result`), and runs on the server. The app never writes records itself.
- Exceptions, enforced by rules: your own `notifications/*.readAt`, your own `users/{nim}.navSlots` and `.home` (layout), and your own `quizAttempts/*.answers` while the attempt runs.
- **Auth uid = NIM/NIP.** Login accepts a NIM/NIP or an email. Praktikan register themselves. The koordinator creates asisten and koordinator accounts, and Firebase emails them a link to set their password.

## Collections

| Collection | Id | Contents | Who reads |
| --- | --- | --- | --- |
| `users` | NIM | `User` + `navSlots`, `createdAt` | self; everyone reads staff profiles; staff read all |
| `labs` | `lab-b` … | `Lab` (`photos` = ids in `labPhotos`) | signed in |
| `labPhotos` | sha256 prefix | `{ labId, dataUrl }` (JPEG ≤ 1024 px, about 150 kB) | signed in |
| `courses`, `classes`, `sessions`, `assignments` | | app types | signed in |
| `attendance` | `${sessionId}__${nim}` | `Attendance` + `classId`, `staffNims` | the student, class staff, koordinator |
| `leaves` | `${sessionId}__${nim}` | `LeaveRequest` + `classId`, `staffNims` | same |
| `checkinAttempts` | | `CheckInAttempt` + `classId`, `staffNims` | same |
| `notes` | | asisten's note about a praktikan (per meeting or class), `visibility` `STAF`/`PRAKTIKAN` | staff; the praktikan when shared |
| `classCovers` | class id | `{ classId, dataUrl }`: the class theme's cover photo | signed in |
| `grades` ¹ | `${assignmentId}__${nim}` | `{ assignmentId, nim, classId, score, staffNims }` (published items) | the student, class staff, koordinator |
| `gradeDrafts` ¹ | same | scores of unpublished items | staff only |
| `quizAttempts` ² | `${quizId}__${nim}` | `QuizAttempt` + `classId`, `staffNims` | the student, class staff, koordinator |
| `quizzes` ² | | `Quiz` without answers + `staffNims` | opened/closed: signed in; drafts: staff |
| `quizKeys` ² | quiz id | `{ classId, staffNims, keys: { [qid]: { correct?, answerKey? } } }` | staff only |
| `reviews` ³ | `${sessionId}__${nim}` | one praktikan's rating and comment of a meeting | the author, koordinator |
| `reviewSummaries` ³ | session id | anonymous average, counts and comments for the asisten | class staff |
| `notifications` | | `AppNotification` | the recipient |
| `log` | `log-0000001` … | `AuditEntry` + `staffNims`, hash-chained | koordinator; asisten for their classes |
| `sessionSecrets` | session id | `{ secret, classId, staffNims }` | staff only |
| `meta/auditHead` | | `{ lastId, hash }` of the newest log entry (the server chains onto it) | server only |
| `fines` | `${sessionId}__${nim}` (same as the attendance record) | `Fine` + `staffNims`: one lateness bill, `UNPAID`/`PENDING`/`PAID`/`VOID` | the praktikan, class asprak, aslab |
| `payments` | Midtrans order id | `Payment`: one payment attempt, `PENDING`/`SUCCESS`/`FAILED`, written only by the payment routes | the praktikan, aslab |
| `devices` | sha256 of the push token | `{ token, platform, nims, updatedAt }`: where to send push | server only |

¹ ² ³ Optional features (grades, quizzes, reviews), off by default (`src/config/features.ts`). While a feature is off, the app doesn't subscribe to its collections and the server refuses its actions. The rules and data stay.

`staffNims` is the class's asisten at write time. When the koordinator changes a class's asisten, the server rewrites `staffNims` on all of that class's records, so the rules stay simple and list queries work.

Times are epoch milliseconds (numbers), the same as the app types.

## Fines and payments (Sprint 4)

- A check-in after start + grace period is late (`graceOf`: the course policy set by the aslab, else the meeting's own). Up to and including the end of the grace period is on time.
- Each late check-in gets exactly one bill: `fines/{id}` uses the attendance record's id, issued in the same transaction as the check-in. Approved izin, or an asprak correction away from Terlambat, voids an unpaid bill (a paid one is flagged `refundDue`). Paying or voiding never changes attendance.
- `POST /api/pay {create}` creates a Midtrans Snap transaction with the server key and returns its payment page. Midtrans calls `POST /api/midtrans/notify`; the server checks `signature_key` (SHA-512 of order_id + status_code + gross_amount + server key), asks Midtrans for the status again, then updates `payments` and `fines` and notifies the praktikan. `POST /api/pay {check}` re-asks Midtrans when the praktikan comes back from the payment page. The app only reads these collections.
- Env (Vercel, server only): `MIDTRANS_SERVER_KEY` (sandbox key `SB-Mid-server-…`). `MIDTRANS_IS_PRODUCTION=true` switches to the live API; leave it unset for the sandbox. The webhook URL is sent with every transaction (`X-Override-Notification`); setting `https://<app domain>/api/midtrans/notify` as the Payment Notification URL in the Midtrans dashboard also works.

## Security notes

- Check-in is evaluated on the server with the server clock (time window, radius, accuracy, mock location, QR).
- QR codes are signed with a random secret per session that students can't read. Location itself is still reported by the phone.
- The audit log is written only by the server and chained by hash. Clients can't write it (rules), and the koordinator's view verifies the whole chain.
- Quiz answer keys never reach students. Scoring happens on the server.

## Setup

1. Service account key: Firebase console → Project settings → Service accounts → Generate new private key. Save it as `.secrets/firebase-admin.json` (git-ignored).
2. `.env.local` (git-ignored):
   - `EXPO_PUBLIC_FIREBASE_*`: web app config (already there).
   - `FIREBASE_ADMIN_CREDENTIALS_BASE64`: base64 of the key JSON, used by the API routes.
   - `EXPO_PUBLIC_API_URL`: the deployed web app (for example `https://<vercel-domain>`). Native builds call the API there.
   - `INSTRUCTOR_AI_API_KEY` (optional): Gemini key for leave classification. Without it, keyword rules are used.
   - `MIDTRANS_SERVER_KEY` (optional): Midtrans sandbox server key, for paying fines.
   - `EXPO_PUBLIC_FEATURE_*` (optional): switch on grades, quizzes or reviews (see `src/config/features.ts`).
3. Vercel project env: the same `EXPO_PUBLIC_FIREBASE_*`, `FIREBASE_ADMIN_CREDENTIALS_BASE64`, `INSTRUCTOR_AI_API_KEY`, `MIDTRANS_SERVER_KEY`, and any `EXPO_PUBLIC_FEATURE_*` you switched on.
4. EAS (APK): set `EXPO_PUBLIC_FIREBASE_*`, `EXPO_PUBLIC_API_URL` (and the same `EXPO_PUBLIC_FEATURE_*` as Vercel) as EAS environment variables for the `preview` profile. `google-services.json` (FCM) sits in the repo root.
5. Rules: `firebase deploy --only firestore:rules,firestore:indexes --project labsync-sprint2-dev`.
6. Data: `npm run firebase:seed -- inspect | wipe --confirm | seed | verify` (see `scripts/seed-firebase.ts`). `verify` re-checks the whole audit chain.

## Demo mode

`EXPO_PUBLIC_DEMO_MODE=1` runs the app without Firebase: the store keeps the sample data (`src/data/demo-seed.ts`) in memory and runs the same shared actions on it, so every screen works and nothing is saved. Any password logs in; the login screen shows Praktikan / Asisten / Koordinator buttons, and on web `?as=praktikan|asisten|admin` starts signed in. Used for screenshots and showcases, for example:

```sh
EXPO_PUBLIC_DEMO_MODE=1 npx expo export --platform web
npx expo serve
```

Never set it in the Vercel or EAS production environment.

## Push notifications

Every notification is written to `notifications` (the in-app inbox) and, on Android, also pushed through FCM (`src/server/push.ts`). The app registers its token with `POST /api/push` after the user allows notifications. `users/{nim}.notifyPrefs` turns off pushes per kind (session opened, schedule, izin, payment); the inbox always gets the notification.

## Leave classification and tone

- **Category** (`Sakit`, `Keluarga`, `Akademik`, `Transportasi / Kendala`, `Lainnya`): Gemini on the server (`src/server/classify-leave.ts`, `INSTRUCTOR_AI_API_KEY`, model `INSTRUCTOR_AI_MODEL`). Without a key, it falls back to keyword rules.
- **Tone** (`positif` / `netral` / `negatif` / `tidak_terbaca`): a local model in `src/lib/sentiment/`. Android runs it on the phone and sends the label with `submitLeave`; for web clients the server runs it. Both are hints for the asisten, who makes the decision.

## Known limits

- Quiz deadlines: the app submits at time-up, and the rules reject late answers (`deadline`). There is no server timer.
- Location is still reported by the phone. Mock-location detection and the rotating QR make faking harder, not impossible.
