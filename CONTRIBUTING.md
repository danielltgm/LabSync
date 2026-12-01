# Berkontribusi ke LabSync

Terima kasih sudah mau membantu. Dokumen ini berisi cara menyiapkan repo, di mana kode baru sebaiknya ditaruh, dan apa yang dicek sebelum PR.

## Setup

1. Pakai Node.js 24, lalu jalankan `npm ci`.
2. Untuk setup paling cepat, isi `.env.local` dengan `EXPO_PUBLIC_DEMO_MODE=1` lalu jalankan `npm run web`. Semua layar jalan pakai data contoh. Untuk Firebase dev, lihat [README](README.md#dengan-firebase-dev).
3. Bacalah [docs/architecture.md](docs/architecture.md) sekali. Isinya pendek, dan menjelaskan kenapa layar tidak pernah menulis ke Firestore secara langsung.

## Di mana menaruh kode

| Kamu mau… | Taruh di |
| --- | --- |
| Menambah layar | `src/app/(app)/…` (satu file = satu rute). Rute modal atau tanpa gesture didaftarkan di `src/app/(app)/_layout.tsx`. |
| Membuat komponen yang dipakai lebih dari satu layar | `src/components/app/` |
| Menambah komponen dasar (select, tabs, …) | `npx @react-native-reusables/cli@latest add <name> --styling-library uniwind` → `src/components/ui/` |
| Mengubah data (presensi, izin, kelas…) | Aksi baru di `src/data/actions.ts`, lalu daftarkan di server. Langkahnya ada di [architecture.md](docs/architecture.md#adding-a-new-action). |
| Menurunkan tampilan dari data | Selector di `src/data/selectors.ts` |
| Membuat kode yang butuh key rahasia atau Node | `src/server/`, dipanggil dari `src/app/api/` |
| Membuat fitur yang bisa dimatikan | Flag di `src/config/features.ts`, dicek di setiap pintu masuknya |

## Gaya kode

- **TypeScript strict**, tanpa `any` kalau bisa. Tipe data ada di `src/data/types.ts`.
- **Import** pakai alias `@/…` (bukan `../../`). Urutannya dirapikan otomatis oleh ESLint: paket dulu, lalu `@/…`, lalu file relatif. Jalankan `npm run lint -- --fix`.
- **Nama file** memakai kebab-case (`check-in-panel.tsx`). Komponen memakai PascalCase, hook memakai `useSomething`.
- **Bahasa**: teks di layar berbahasa Indonesia yang santai tapi jelas (praktikan, asisten/asprak, koordinator/aslab). Komentar kode berbahasa Inggris, dan isinya menjelaskan *kenapa*, bukan *apa*.
- **Styling** pakai `className` (Uniwind) dan token di `src/global.css`. Jangan menulis warna hex di layar, kecuali untuk peta, QR, dan widget (`src/lib/theme.ts`).
- **Platform**: kode khusus Android/iOS ditaruh di `foo.native.ts`, khusus web di `foo.web.tsx`. Hindari `Platform.OS` untuk memilih modul berat, karena modulnya tetap ikut ke bundle.
- **Expo**: pakai `npx expo install <paket>` (bukan `npm install`) supaya versinya cocok dengan SDK 58. Folder `android/` dan `ios/` dibuat otomatis, jadi jangan diedit. Konfigurasi native ada di `app.json`.

## Sebelum PR

```sh
npm run check        # ESLint + TypeScript, harus bersih
```

- Coba alur yang kamu ubah di mode demo (web) dengan peran yang relevan.
- Kalau menyentuh fitur native (widget, push, kamera, lokasi, keyboard), coba juga di APK atau development build.
- Kalau menambah koleksi Firestore atau mengubah siapa boleh membaca apa, perbarui `firestore.rules` dan [docs/backend.md](docs/backend.md).
- Jangan commit `.env.local`, `.secrets/`, atau file `*.local.json`. Semuanya sudah ada di `.gitignore`.

## Commit dan branch

- Branch: `feat/<topik>`, `fix/<topik>`, atau `chore/<topik>`.
- Pesan commit mengikuti riwayat repo: `feat(scope): ringkasan singkat`, `fix(scope): …`, atau `chore(scope): …`. Contoh: `fix(presensi): tolak akurasi gps di atas batas lab`.
- Satu PR untuk satu perubahan yang utuh. Sertakan tangkapan layar kalau tampilannya berubah.
