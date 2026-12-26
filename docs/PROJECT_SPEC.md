# AlbetLearn.ai — Project Specification & Blueprint

## 1. Identitas & Konvensi Proyek

| Properti | Nilai |
| --- | --- |
| **Brand** | **AlbetLearn.ai** |
| **Kategori** | Aplikasi Web Belajar Adaptif Berbasis AI (*Offline-First*) |
| **Nama Package (`package.json`)** | `albetlearn-ai` |
| **Database IndexedDB (Dexie.js)** | `AlbetLearnDB` |
| **Zustand Persist Key** | `albetlearn-settings-v1` |
| **Format File Backup** | `albetlearn-backup-YYYY-MM-DD.json` |

---

## 2. Tech Stack

- **Framework & Bahasa**: Next.js (App Router, TypeScript strict)
- **Styling & Animasi**: Tailwind CSS, Framer Motion (`framer-motion`), Ikon `lucide-react`
- **AI & Validasi Skema**: Vercel AI SDK + `zod` dengan **AI Provider Switcher** (*Gemini / Groq / Ollama*)
- **Mesin Spaced Repetition**: `ts-fsrs` (Free Spaced Repetition Scheduler)
- **Visualisasi Graf Pengetahuan**: `@xyflow/react`
- **Penyimpanan Lokal (Offline-First)**: Dexie.js (`dexie`) di atas IndexedDB (`AlbetLearnDB`)
- **State Manajemen & Pengaturan**: Zustand (`zustand`) dengan `persist` middleware (`albetlearn-settings-v1`)
- **Ekstraksi Dokumen Lokal**: `pdfjs-dist` (PDF), `mammoth` (DOCX), plus parser native TXT/MD/Teks & OCR/Vision untuk Foto

---

## 3. Fitur Inti

### 3.1 Multimodal Ingestion
Pengguna dapat memasukkan materi belajar melalui berbagai sumber:
- Dokumen **PDF** (`pdfjs-dist`), **DOCX** (`mammoth`), **TXT**, **Markdown (`.md`)**
- **Teks tempel (paste)** langsung
- **Foto / Gambar catatan** (melalui model vision / OCR)

Pipeline AI (tervalidasi ketat oleh `zod`) akan mengekstrak dan memecah satu modul menjadi paket belajar terstruktur untuk **5 Mode Belajar**:

### 3.2 Lima Mode Belajar Adaptif
1. **Knowledge Graph & FIRe** (`graph`)
   - Peta konsep interaktif berbasis `@xyflow/react` lengkap dengan relasi prasyarat (*prerequisite edges*).
   - **Mastery Gating**: mengunci konsep lanjutan hingga prasyarat mencapai ambang penguasaan (*BKT Threshold*).
   - **FIRe (Fractional Implicit Repetition)**: latihan pada konsep lanjutan secara otomatis mengalirkan kredit repetisi parsial (berdasarkan bobot %) ke node prasyaratnya.
2. **Active Recall FSRS** (`recall`)
   - Kartu flashcard adaptif yang dijadwalkan dengan algoritma `ts-fsrs` sesuai target retensi pengguna.
   - **Confidence Calibration**: pengguna menandai tingkat keyakinan sebelum melihat jawaban untuk mendeteksi *overconfidence* (*illusion of competence*).
3. **Interleaved Quiz & Diagnosis** (`quiz`)
   - Kuis tercampur (*interleaved*) lintas konsep atau berurutan (*sequential*) sesuai pengaturan.
   - Format pilihan ganda, esai singkat, benar/salah, atau studi kasus.
   - **Bayesian Knowledge Tracing (BKT)** untuk menghitung probabilitas penguasaan tiap konsep.
   - **Loop Miskonsepsi**: mendeteksi pola kesalahan berulang dan menyuntikkan kartu/soal korektif secara otomatis.
4. **Feynman Voice & Socratic AI** (`feynman`)
   - Pengguna menjelaskan ulang konsep dengan suara (*Web Speech API*) atau teks seolah mengajar pemula.
   - Tutor AI Socratic menggali celah pemahaman menggunakan pertanyaan balik dan menilai penjelasan dengan rubrik terkalibrasi (Longgar / Standar / Ketat).
5. **Fast-Recall Cram H-1** (`cram`)
   - Mode drill cepat berbatas waktu menjelang ujian (H-1) yang memprioritaskan konsep dengan probabilitas lupa tertinggi dan miskonsepsi aktif.

### 3.3 Settings Studio (Real-Time)
Panel pengaturan 5 tab yang langsung mengubah perilaku UI, navigasi, dan mesin kognitif secara real-time, tersimpan di `localStorage` (`albetlearn-settings-v1`):
- **5 Preset Cepat**:
  1. `Mastery Penuh` — Seluruh 5 mode aktif, FIRe penuh, Mastery Gating ketat, retensi FSRS 90%.
  2. `Kebut Ujian (H-1)` — Fokus Recall, Quiz, dan Cram H-1; materi ringkas, drill intensif, Mastery Gating nonaktif.
  3. `Fokus Konsep & Esai` — Fokus Knowledge Graph, Quiz esai/kasus, dan Feynman Socratic dengan rubrik ketat.
  4. `Hafalan Kilat` — Fokus Active Recall FSRS & Cram H-1, interleaving aktif, umpan balik instan.
  5. `Kustom` — Otomatis aktif saat pengguna mengubah parameter apa pun secara manual.
- **5 Kelompok Pengaturan**:
  - **a. Mode Belajar**: Toggle on/off untuk 5 mode (`graph`, `recall`, `quiz`, `feynman`, `cram`). Mode yang dimatikan otomatis tersembunyi dari navigasi utama.
  - **b. Ekstraksi & AI**: Kedalaman materi (`ringkas` / `seimbang` / `mendalam`), bahasa materi (`id` / `en` / `bilingual`), format kuis (`pilihan_ganda` / `esai` / `campuran`), gaya tutor (`socratic` / `langsung` / `analogi`), target jumlah node, kartu flashcard, dan soal kuis.
  - **c. Mesin Kognitif**: Toggle Mastery Gating, toggle FIRe + bobot kredit % (10–80%), toggle Confidence Calibration, toggle Loop Miskonsepsi, ambang BKT Threshold (0.50–0.95), dan Target Retensi FSRS (0.75–0.97).
  - **d. Kuis, Feynman & Drill**: Urutan soal (`interleaved` / `berurutan`), waktu pembahasan (`instan` / `akhir_sesi`), timer soal (detik / nonaktif), input suara Feynman + bahasa suara (`id-ID` / `en-US`), ketatnya rubrik (`longgar` / `standar` / `ketat`), durasi sesi drill Cram H-1 (menit).
  - **e. Tampilan**: Tema (`dark` Dark Minimalis / `amoled` AMOLED Pure Black / `light` High-Contrast Light), ukuran teks (`sm` / `md` / `lg`), Mode Zen (menyembunyikan krom navigasi sekunder), dan Reduced Motion (mematikan animasi non-esensial).

---

## 4. Arsitektur Data Offline-First (`AlbetLearnDB`)

Disimpan sepenuhnya di browser melalui Dexie.js (`src/lib/db/dexie.ts`):

| Tabel | Primary Key & Index | Kegunaan |
| --- | --- | --- |
| `modules` | `id, title, sourceType, createdAt, updatedAt` | Metadata modul hasil ingesti (PDF/DOCX/TXT/MD/Teks/Foto) |
| `nodes` | `id, moduleId, masteryScore, unlocked, updatedAt` | Konsep dalam Knowledge Graph + skor BKT & status mastery gating |
| `edges` | `id, moduleId, sourceNodeId, targetNodeId, weight` | Relasi prasyarat antar node konsep untuk FIRe & gating |
| `flashcards` | `id, moduleId, nodeId, due, state, stability, difficulty` | Kartu Active Recall dengan field kompatibel `ts-fsrs` |
| `quizzes` | `id, moduleId, nodeId, format, difficulty, misconceptionCount` | Bank soal kuis, opsi/rubrik, dan pelacakan miskonsepsi |
| `studyLogs` | `id, moduleId, nodeId, mode, rating, confidence, createdAt` | Riwayat sesi belajar untuk analitik retensi, kalibrasi, & FIRe |

Backup dan pemulihan seluruh database diekspor dalam format JSON bernama `albetlearn-backup-YYYY-MM-DD.json`.

---

## 5. Aturan Desain & Keamanan

1. **Minimalis & Kontras Tinggi**: Palet monokrom tegas (hitam pekat / abu gelap / putih murni) dengan aksen semantik minimal agar fokus kognitif terjaga tanpa distraksi visual.
2. **Berbasis Ikon**: Setiap mode belajar, status kognitif, preset, dan aksi menggunakan ikon `lucide-react` yang jelas dan konsisten.
3. **Responsif Desktop & Mobile**: Layout adaptif — sidebar ramping di desktop, bilah navigasi bawah (*bottom tab bar*) dan laci pengaturan (*drawer/modal*) di layar mobile.
4. **Tanpa Hardcode API Key**:
   - Dilarang keras menyimpan API key Gemini, Groq, atau kredensial apa pun di kode sumber maupun repositori.
   - Kunci API hanya diambil dari environment variable server (`.env.local`) atau konfigurasi lokal pengguna saat runtime.
5. **Aksesibilitas & Performa**: Hormati `Reduced Motion`, ukuran teks dinamis, dan hidrasi aman Next.js (tanpa hydration mismatch pada Zustand persist).

---

## 6. Struktur Direktori Target

```text
albetlearn.ai/
├── docs/
│   ├── PROJECT_SPEC.md
│   └── PROGRESS.md
├── src/
│   ├── app/
│   │   ├── layout.tsx
│   │   ├── page.tsx
│   │   └── globals.css
│   ├── components/
│   │   ├── shell/          # AppShell, Sidebar/MobileNav, ModeWorkspace
│   │   └── settings/       # SettingsStudio (5 tabs + 5 quick presets)
│   ├── lib/
│   │   └── db/
│   │       └── dexie.ts    # AlbetLearnDB (Dexie v4 EntityTable)
│   └── store/
│       └── useSettingsStore.ts
└── package.json
```
