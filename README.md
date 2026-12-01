<div align="center">

<img src="assets/images/icon.png" width="112" alt="Logo LabSync" />

# LabSync

**Satu aplikasi untuk praktikum: jadwal, presensi dari dalam lab, izin, dan denda.**

Dibuat untuk Lab Informatika FSM UNDIP · Android & Web

![Expo SDK 58](https://img.shields.io/badge/Expo-SDK%2058-000020?logo=expo&logoColor=white)
![React Native](https://img.shields.io/badge/React%20Native-0.88-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Firebase](https://img.shields.io/badge/Firebase-Auth%20%2B%20Firestore-FFCA28?logo=firebase&logoColor=black)
![Vercel](https://img.shields.io/badge/API-Vercel-000000?logo=vercel&logoColor=white)

[Situs](https://labsync.myudak.com) · [Fitur](#-fitur) · [Menjalankan](#-menjalankan) · [Sprint](#-perjalanan-sprint) · [Dokumentasi](docs/README.md)

<br />

<img src="docs/screenshots/hero.png" alt="Lima layar LabSync: rekap sesi, presensi berbasis lokasi, beranda praktikan, QR presensi, dan tagihan denda" />

</div>

## ✨ Fitur

### Praktikan

Lihat jadwal, presensi dengan satu ketukan saat sesi dibuka, ajukan izin dengan lampiran, bayar denda keterlambatan, dan pasang widget LabSync di layar utama.

| Jadwal | Ajukan izin | Widget Android |
| :---: | :---: | :---: |
| <img src="docs/screenshots/praktikan-jadwal.png" width="240" alt="Jadwal harian praktikan" /> | <img src="docs/screenshots/praktikan-izin.png" width="240" alt="Form pengajuan izin" /> | <img src="docs/screenshots/praktikan-widget.png" width="240" alt="Pengaturan widget layar utama" /> |

### Asisten (asprak)

Buka sesi dan tentukan cara presensinya (lokasi, QR, atau bebas). Rekap terlihat langsung tanpa refresh. Asisten meninjau izin, menulis catatan untuk praktikan, mengatur tema kelas, dan membagikan info pertemuan.

| Tinjau izin | Tema kelas | Bagikan pertemuan |
| :---: | :---: | :---: |
| <img src="docs/screenshots/asisten-izin.png" width="240" alt="Daftar izin yang perlu ditinjau" /> | <img src="docs/screenshots/asisten-tema.png" width="240" alt="Editor tema kelas" /> | <img src="docs/screenshots/asisten-bagikan.png" width="240" alt="Pop-up bagikan pertemuan" /> |

### Koordinator (aslab)

Kelola pengguna dan kelas (termasuk impor dari Excel), atur ruangan lengkap dengan foto dan titik lokasinya, dan pantau dasbor kegiatan lab serta keuangan denda.

| Beranda koordinator | Dasbor | Ruangan lab |
| :---: | :---: | :---: |
| <img src="docs/screenshots/koordinator-beranda.png" width="240" alt="Konsol koordinator" /> | <img src="docs/screenshots/koordinator-dasbor.png" width="240" alt="Dasbor kegiatan lab dan denda" /> | <img src="docs/screenshots/koordinator-ruangan.png" width="240" alt="Detail ruangan lab dengan peta" /> |

### Di tablet dan laptop

<img src="docs/screenshots/tablet-asisten.png" alt="Beranda asisten di tablet dengan navigasi samping" />

### Semua fitur

| | Fitur | Keterangan |
| :---: | --- | --- |
| 📍 | **Presensi berbasis lokasi** | Server mengecek radius lab, akurasi GPS, lokasi palsu, dan jam sesi memakai jam server, bukan jam HP. |
| 🔳 | **QR presensi** | QR di layar asisten berganti tiap 15 detik. Bisa diwajibkan per pertemuan. |
| 📝 | **Izin** | Alasan izin dikategorikan otomatis oleh Gemini, sedangkan nadanya dibaca oleh model lokal di HP. Keputusan tetap di tangan asisten. |
| 💸 | **Denda + Midtrans** | Presensi terlambat otomatis menjadi tagihan yang bisa dibayar lewat QRIS, e-wallet, atau VA. Statusnya jadi lunas setelah Midtrans mengonfirmasi. |
| 🔔 | **Notifikasi push** | Sesi dibuka, jadwal berubah, keputusan izin, denda, dan pengingat sebelum sesi. Tiap jenis bisa dimatikan. |
| 🧩 | **Widget Android** | Jadwal berikutnya, ringkasan kehadiran, dan dock pintasan, dengan warna, motif, dan maskot yang bisa diatur. |
| 🎨 | **Tema kelas** | Warna, ikon, pola, dan foto sampul per kelas. |
| 🗺️ | **Peta & ruangan** | Peta lab (OpenStreetMap) beserta foto ruangan, fasilitas, dan petunjuk arah. |
| 📊 | **Rekap & export** | Matriks presensi per kelas dan export Excel untuk rekap sesi, kelas, dan log. |
| 🧾 | **Log audit** | Setiap perubahan oleh staf tercatat dengan alasannya. Rantai hash membuat log yang diubah langsung ketahuan. |
| 👥 | **Multi akun** | Beberapa akun dalam satu HP, dan pindah akun cukup sekali ketuk. |
| 🎛️ | **Beranda bisa diatur** | Pilih tiga tombol di bottom bar, lalu atur urutan dan tampilan blok di Beranda. |

> **Fitur opsional:** buku nilai, kuis terkunci, dan ulasan pertemuan sudah dibuat tapi dimatikan secara bawaan. Cara menyalakannya ada di [Fitur opsional](#fitur-opsional).

## 🚀 Menjalankan

### Yang dibutuhkan

| | Untuk apa |
| --- | --- |
| **Node.js 24** + npm | Wajib |
| Browser | Mode demo dan pengembangan di web |
| HP Android dengan APK LabSync atau *development build* | Mencoba fitur native: widget, push, kamera, lokasi. Expo Go **tidak** bisa dipakai karena aplikasi ini memakai modul native di luar Expo Go. |
| `.env.local` dan `.secrets/firebase-admin.json` dari PM | Hanya untuk mode Firebase (data asli) |
| Akun EAS dan Vercel | Hanya untuk merilis |

### 1. Pasang dependensi

```sh
npm ci
```

### 2a. Mode demo, tanpa Firebase (paling cepat)

Semua layar jalan dengan data contoh di memori, dan tidak ada yang tersimpan.

Buat file `.env.local` di root repo dengan isi satu baris:

```sh
EXPO_PUBLIC_DEMO_MODE=1
```

Lalu jalankan `npm run web`.

Di layar login, pilih **Praktikan**, **Asisten**, atau **Koordinator**. Bisa juga langsung buka `http://localhost:8081/?as=asisten`.

### 2b. Mode Firebase, dengan data dev

1. Taruh `.env.local` dan `.secrets/firebase-admin.json` dari PM di root repo. Daftar variabelnya ada di [`.env.example`](.env.example).
2. Jalankan `npm run web`. Rute API `/api/*` ikut berjalan di server Expo yang sama.
3. Untuk mencoba di HP, jalankan `npm start` lalu scan QR-nya dari *development build*.

### Perintah

| Perintah | Fungsi |
| --- | --- |
| `npm run web` · `npm start` | Server dev (web, atau QR untuk *development build*) |
| `npm run check` | Lint dan typecheck. Wajib bersih sebelum PR. |
| `npm run lint -- --fix` | Merapikan urutan import dan perbaikan lint otomatis |
| `npm run export:web` | Build web dan API ke `dist/` |
| `npm run firebase:seed -- inspect` | Melihat isi Firestore dev (juga ada `seed`, `verify`, dan `wipe --confirm`) |

### Fitur opsional

Tambahkan baris berikut ke `.env.local`, lalu jalankan `npx expo start --clear`:

```sh
EXPO_PUBLIC_FEATURE_GRADES=1    # buku nilai
EXPO_PUBLIC_FEATURE_QUIZZES=1   # kuis terkunci per pertemuan
EXPO_PUBLIC_FEATURE_REVIEWS=1   # ulasan anonim setelah pertemuan
```

Untuk APK dan web produksi, variabel yang sama juga diisi di EAS dan Vercel. Detailnya ada di [`src/config/features.ts`](src/config/features.ts).

### Rilis

| Target | Cara |
| --- | --- |
| Web + API | Vercel, dibangun dari `vercel.json` (`expo export --platform web` + `api/index.js`) |
| APK Android | `npx eas-cli@latest build -p android --profile preview` |

## 🧱 Arsitektur singkat

```
HP / browser ──baca (realtime)──►  Firestore  (dibatasi firestore.rules)
     │
     └──tulis──►  POST /api/act  ──►  src/server/act.ts  ──►  aksi bersama di src/data/actions.ts
                                                            ──►  Firestore + log audit + push
```

Layar tidak pernah menulis ke database secara langsung. Setiap perubahan lewat satu aksi yang dijalankan oleh server, dan mode demo menjalankan aksi yang sama di memori.

```
src/
├── app/          layar dan rute API (Expo Router, satu file = satu rute)
├── components/   app/ komponen LabSync · ui/ komponen dasar · map/ peta
├── config/       saklar fitur
├── data/         tipe, state, aksi, selector
├── server/       kode khusus server (Midtrans, FCM, Gemini, admin)
├── widgets/      widget Android
└── lib/ hooks/   utilitas dan hook
```

Penjelasan lengkap: [docs/architecture.md](docs/architecture.md) · [docs/backend.md](docs/backend.md) · [docs/ui.md](docs/ui.md)

## 🗓️ Perjalanan sprint

| Sprint | Fokus | Hasil |
| :---: | --- | --- |
| **1** | UI dan alur lokal | Beranda, navigasi, dan kontrol sesi. Kartu praktikan, form, dan feedback presensi. Rekap, riwayat, dan *empty state*. Semuanya masih memakai state lokal. |
| **2** | Akun dan data bersama | Firebase Auth dengan peran. CRUD kelas, peserta, jadwal, dan sesi di Firestore. Presensi per akun tanpa dobel. Pengajuan izin dengan kategori AI. Rekap *realtime* dan review izin oleh asisten. |
| **3** | Presensi sungguhan | Presensi lokasi dan QR yang dinilai server. Peta lab dan aktivitas *realtime*. Notifikasi push (FCM). Desain ulang total dengan gaya "poster" dan maskot Labi. Layout tablet. Log audit berantai hash. |
| **4** | Denda dan operasional lab | Denda keterlambatan dengan pembayaran Midtrans dan riwayat bayar. Nada izin dari model lokal. Dasbor aslab. Impor dan pemindahan praktikan. Widget Android dan tema kelas. |

## 👥 Tim

| Nama | Peran |
| --- | --- |
| **Yudha** | PM · beranda dan navigasi, peta, notifikasi push, desain ulang, denda dan Midtrans, widget |
| **Daniel** | Akun dan peran, CRUD kelas dan sesi, skema lab, aktivitas lab, impor dan pemindahan praktikan |
| **Agil** | Presensi (form, lokasi, QR, kamera), pengajuan izin dan integrasi AI |
| **Zufar** | Rekap dan riwayat, review izin, nada izin (sentimen), dasbor aslab |

Mau ikut berkontribusi? Baca [CONTRIBUTING.md](CONTRIBUTING.md).
