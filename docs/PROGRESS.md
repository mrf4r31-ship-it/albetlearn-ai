# AlbetLearn.ai — Roadmap & Progress Tracker

Pelacakan progres pengembangan aplikasi web belajar adaptif offline-first **AlbetLearn.ai** dari Milestone 1 hingga Milestone 5.

---

## Milestone 1: Fondasi Proyek, Database Offline, Settings Studio & UI Shell
- [x] Buat dokumentasi blueprint `docs/PROJECT_SPEC.md` dan checklist `docs/PROGRESS.md`
- [x] Inisialisasi Next.js (App Router, TypeScript, Tailwind CSS) dengan nama package `albetlearn-ai`
- [x] Instal paket inti: `dexie`, `zustand`, `lucide-react`, `framer-motion`, `zod`, `ts-fsrs`
- [x] Implementasi `src/lib/db/dexie.ts` (`AlbetLearnDB`) dengan tabel `modules`, `nodes`, `edges`, `flashcards`, `quizzes`, dan `studyLogs`
- [x] Implementasi `src/store/useSettingsStore.ts` (Zustand persist `albetlearn-settings-v1`) dengan 5 preset cepat dan 5 kelompok pengaturan
- [x] Bangun UI Shell minimalis kontras tinggi (**AlbetLearn.ai**) dengan navigasi 5 mode dinamis dan panel **Settings Studio** 5 tab real-time
- [x] Verifikasi bebas error dengan `npx tsc --noEmit` dan `npm run build`

---

## Milestone 2: Multimodal Ingestion & AI Provider Switcher
- [x] Instal paket pendukung ingesti & AI: `ai`, `@ai-sdk/google`, `@ai-sdk/openai`, `pdfjs-dist`, `mammoth`
- [x] Bangun AI Provider Switcher (`src/lib/ai/provider.ts`: Gemini default `gemini-2.5-flash`, fallback Groq / Ollama lokal) tanpa hardcode API key
- [x] Implementasi parser lokal client-side (`src/lib/parsers/document.ts`) untuk PDF (+ pemilih rentang halaman/bab jika >15 halaman), DOCX, TXT, MD, Teks tempel, dan Foto/Gambar ke base64
- [x] Definisikan skema ekstraksi terstruktur berbasis `zod` (`src/lib/ai/schemas.ts`: `ModuleOutputSchema` + sanitasi DAG bebas siklus) dan API Route `src/app/api/ai/ingest/route.ts` memakai `generateObject()` dengan penerapan Settings Studio
- [x] Bangun antarmuka Upload Hub (drag-and-drop, paste teks, foto/kamera, progres ekstraksi, daftar modul tersimpan, & tombol "Muat Modul Demo Instan" tanpa API key) serta simpan ke `AlbetLearnDB`

---

## Milestone 3: Mode 1 (Knowledge Graph & FIRe) & Mode 2 (Active Recall FSRS)
- [x] Instal `@xyflow/react` dan bangun mesin kognitif di `src/lib/cognitive/` (`bkt.ts`, `fire.ts`, `fsrs.ts`)
- [x] Implementasi Mode 1 (`src/components/modes/KnowledgeGraph.tsx`) dengan visualisasi DAG 4 status warna (Hijau Mastered, Kuning Learning/Fragile, Merah Miskonsepsi, Abu-abu Locked)
- [x] Implementasi algoritma **Mastery Gating** berbasis ambang BKT (`bktThreshold`) dan panel drawer konsep (Micro-Lesson, Worked Example, daftar prasyarat, aksi "Latih Node Ini" & "Tandai Selesai")
- [x] Implementasi mesin **FIRe (Fractional Implicit Repetition)** yang mengalirkan kredit penguasaan parsial ke prasyarat di `AlbetLearnDB` beserta notifikasi toast singkat
- [x] Implementasi Mode 2 (`src/components/modes/ActiveRecall.tsx`) dengan antrean FSRS, animasi flip (patuh `Reduced Motion`), wajib kalibrasi keyakinan (Tebak / Ragu / Yakin), Loop Miskonsepsi (Salah + Yakin sisip ulang 2 langkah lagi), dan penyimpanan langsung ke `AlbetLearnDB`

---

## Milestone 4: Mode 3 (Interleaved Quiz), Mode 4 (Feynman Tutor) & Mode 5 (Cram H-1)
- [x] Buat API Route `src/app/api/ai/quiz-gen/route.ts` (`generateObject()` + Zod) untuk menghasilkan 5 soal tambahan pada node terlemah sesuai format & bahasa di Settings
- [x] Buat API Route `src/app/api/ai/feynman/route.ts` (`generateObject()` + Zod) untuk evaluasi rubrik (skor 0–100, akurasi, celah logika, prasyarat bolong) & 1 pertanyaan Socratic tanpa membocorkan jawaban
- [x] Bangun Mode 3 (`src/components/modes/InterleavedQuiz.tsx`) dengan dukungan Interleaving vs Berurutan, Pembahasan Langsung vs Mode Ujian, timer per soal, grafik bar kelemahan per node, "Ulangi Soal Salah", dan "Generate Soal Tambahan AI" ke `AlbetLearnDB`
- [x] Bangun Mode 4 (`src/components/modes/FeynmanTutor.tsx`) dengan input teks & mikrofon Web Speech API (bahasa dari Settings + fallback rapi), kartu evaluasi rubrik, sesi tanya-jawab Socratic bertahap, serta auto-boost mastery node ke `AlbetLearnDB`
- [x] Bangun Mode 5 (`src/components/modes/CramMode.tsx`) dengan 3 sub-tab: Intisari Prioritas Ujian (urut `examWeight` tertinggi & mastery terendah), Kartu Mnemonics, dan Drill Kilat (timer durasi drill, tombol cepat Benar/Salah, combo counter, skor akhir)

---

## Milestone 5: Backup, PWA, Responsive Polish & Playwright E2E
- [x] Tambahkan di tab Tampilan & Data (`src/components/settings/SettingsStudio.tsx` & `src/lib/db/backup.ts`): Export Backup (`albetlearn-backup-YYYY-MM-DD.json`), Import Backup `.json` tervalidasi Zod, dan Reset Semua Data dengan modal konfirmasi
- [x] Tambahkan `public/manifest.json` (`"name": "AlbetLearn.ai"`, `"short_name": "AlbetLearn"`), ikon PWA minimalis (`icon.svg`, `icon-192.png`, `icon-512.png`), dan metadata PWA di `src/app/layout.tsx`
- [x] Rapikan tampilan mobile (bottom nav safe-area & touch target, drawer Settings `h-dvh`, serta kontrol zoom React Flow)
- [x] Instal `@playwright/test` dan bangun skrip E2E `tests/e2e/albetlearn.spec.ts` (Muat Modul Demo Instan, persistensi Preset & Tema pasca reload, 2 kartu Active Recall termasuk Salah + Yakin, 1 sesi Kuis & grafik diagnosis, Export JSON tanpa console error)
- [x] Verifikasi produksi akhir (`npx tsc --noEmit`, `npm run lint`, `npm run build`, dan `npx playwright test` — seluruh tes lulus)

---

## Milestone 6 (v2.0 Fase A): Unified Auth (Supabase + Google OAuth) & Cloud Sync
- [x] Instal `@supabase/supabase-js` dan `@supabase/ssr`
- [x] Implementasi utilitas Supabase App Router (`src/lib/supabase/client.ts`, `server.ts`, `admin.ts`, `src/middleware.ts`) yang aman (return `null` tanpa crash) bila env belum diset dan tidak memblokir Mode Tamu
- [x] Buat `src/app/auth/callback/route.ts` untuk `exchangeCodeForSession(code)` dengan penanganan error ramah
- [x] Bangun `AuthProvider.tsx`, `AuthModal.tsx` (Google OAuth, Email/Password Masuk & Daftar, Atur Password via `updateUser`, Lanjut sebagai Tamu), serta `AccountMenu.tsx` di `AppShell.tsx` dengan auto-upsert profil ke `profiles`
- [x] Implementasi `src/lib/db/cloudSync.ts` untuk sinkronisasi otomatis `AlbetLearnDB` + `useSettingsStore` ke `user_sync_state` berbasis perbandingan `updated_at`

---

## Milestone 7 (v2.0 Fase B): Zero-Config Auto-Connect AI via Supabase
- [x] Upgrade `src/lib/ai/provider.ts` menjadi Auto-Connect Multi-Tier Router (Tier 1 Supabase Key Pool + rotasi cooldown 15 menit, Tier 2 Server Env Fallback, Tier 3 Ollama Lokal probe 1500ms, Tier 4 Offline Smart Engine)
- [x] Bangun `src/lib/ai/offlineFallback.ts` deterministik dan lolos validasi Zod untuk `ingest`, `quiz-gen`, dan `feynman`
- [x] Implementasi `src/lib/ai/supabaseGuard.ts` untuk kuota persisten (`ai_usage_logs`: 40/24j login, 10/24j tamu via SHA-256 IP) dan cache SHA-256 (`ai_cache`)
- [x] Perbarui `/api/ai/ingest`, `/api/ai/quiz-gen`, `/api/ai/feynman` dengan `maxDuration = 60` + metadata `{ engineUsed, cached, quotaRemaining }`, serta buat `/api/ai/status`
- [x] Integrasikan unggah file asli ke Supabase Storage (`module-files`, maks 10MB) di latar belakang dan bersihkan seluruh UI dari peringatan/input API key

---

## Milestone 8 (v2.0 Fase C): Multi-Subject Engine, Rich Content, Focus Home, Diagnostik & Analitik
- [x] Bangun Adaptive Multi-Subject Engine (`src/lib/ai/subjectProfiles.ts`: `auto`, `stem`, `programming`, `conceptual`, `language`, `humanities`) + Dexie schema v2 (`subjectDomain`) terintegrasi ke `backup.ts` & `cloudSync.ts`
- [x] Instal `react-markdown`, `remark-math`, `rehype-katex`, `katex`, `rehype-highlight` dan bangun `RichContent.tsx` (LaTeX, syntax highlight, salin kode, Cloze Deletion `{{...}}`) serta `SpeakButton.tsx` (Web Speech Synthesis TTS) di seluruh mode belajar
- [x] Bangun `FocusHome.tsx` sebagai beranda utama dengan tombol **"Mulai Sesi Hari Ini"** (lintas seluruh modul), metrik jatuh tempo, *Memory Stability*, streak harian, dan pustaka modul
- [x] Bangun `DiagnosticTest.tsx` (Tes Diagnostik Cepat 5 Soal) pasca-ekstraksi modul dengan auto-mastered untuk jawaban Benar + Yakin
- [x] Bangun `StudyAnalytics.tsx` (heatmap aktivitas 30 hari, penguasaan per modul, daftar Topik Rawan Lupa + 1-klik "Latih Sekarang", dan akurasi kalibrasi keyakinan)
- [x] Verifikasi final penuh (`npm run lint`, `npx tsc --noEmit`, `npm run build`, dan `npx playwright test` — 100% lulus tanpa console error)

---

## Milestone 9 (Final Polish): Pengaturan Jumlah & Kesulitan Kuis + Hardening Koneksi AI Otomatis
- [x] Tambahkan field opsional `difficulty?: "easy" | "medium" | "hard"` pada skema kuis (`schemas.ts` & `dexie.ts`, kompatibel mundur) serta persist `quizQuestionCount` (`3–30`), `quizDifficulty` (`easy|medium|hard|adaptive`), dan `quizFocus` (`all|weak`) di `useSettingsStore.ts`, `SettingsStudio.tsx`, `backup.ts`, dan `cloudSync.ts`
- [x] Upgrade `/api/ai/quiz-gen` dengan validasi `count` (`3–30`), pemecahan 2 batch untuk `count > 15`, panduan Bloom C1–C6/Adaptif, deduplikasi `existingQuestions`, serta sinkronisasi ke `/api/ai/ingest` dan `offlineFallback.ts`
- [x] Bangun Panel Pengaturan Kuis Cepat di `InterleavedQuiz.tsx` (tombol cepat `5/10/15/20` + slider/input `3–30`, pill kesulitan, fokus topik, tombol "Mulai Kuis" dengan auto top-up, tombol "Generate Soal Baru (AI)", dan badge kesulitan di setiap soal)
- [x] Hardening koneksi AI otomatis di `provider.ts` (multi-key `GOOGLE_GENERATIVE_AI_API_KEYS`, `GEMINI_API_KEY`, server-side `console.warn` aman tanpa ekspos key) & indikator status ringkas `/api/ai/status` di Header, Upload Hub, dan Kuis
- [x] Perbarui `.env.example`, tambahkan tes Playwright Milestone 9, dan verifikasi lulus 100% (`npm run lint`, `npx tsc --noEmit`, `npm run build`, `npx playwright test`)

---

## Milestone 10 (Daily Usability Upgrade): UX Polish, CRUD Editor + Catatan, Tanya AI Kontekstual & Keyboard Shortcuts
- [x] Satukan sumber kebenaran jumlah soal (`quizQuestionCount` di `useSettingsStore.ts` & `SettingsStudio.tsx` dengan migrasi mundur), ubah modul header `AppShell.tsx` menjadi dropdown switcher cepat, tambahkan bahasa awam di tab Kognitif, dan bangun `QuickOnboardingModal.tsx` (skippable, flag `localStorage`)
- [x] Tambahkan field `personalNotes?: string` pada `ConceptNode` (Dexie v3 aman, `backup.ts`, `cloudSync.ts`) beserta CRUD Editor & Catatan Pribadi auto-save di `KnowledgeGraph.tsx`, Edit/Hapus/Tambah Flashcard Manual (dukung Cloze) di `ActiveRecall.tsx`, serta Edit/Hapus Soal di review `InterleavedQuiz.tsx`
- [x] Bangun API Route `/api/ai/explain` (`maxDuration = 60`, `provider.ts` + `supabaseGuard.ts` + `offlineFallback.ts`) dan komponen `ContextualExplain.tsx` ("Bingung? Jelaskan Lebih Sederhana") di Knowledge Graph, Active Recall, dan pembahasan salah Interleaved Quiz
- [x] Implementasikan Keyboard Shortcuts dengan hint desktop halus di `ActiveRecall.tsx` (`Space`, `1/2/3`, `←`/`→`) dan `InterleavedQuiz.tsx` (`A–D`/`1–4`, `Enter`), nonaktif otomatis saat mengetik di input/textarea
- [x] Tambahkan tes E2E Milestone 10 di `tests/e2e/albetlearn.spec.ts` dan verifikasi 100% lulus (`npm run lint`, `npx tsc --noEmit`, `npm run build`, `npx playwright test`)

---

## Milestone 11 (Deep Navy Brand Identity & Landing Showcase `#fitur` via `craft-anything`)
- [x] Audit clean-room referensi `https://pelajarin.ai/#fitur` (desktop & mobile) via Playwright dan dokumentasikan pola UX/UI ke `docs/UX_BLUEPRINT.md`
- [x] Terapkan sistem desain **Biru Tua (Deep Navy)** di seluruh aplikasi (`globals.css`, `layout.tsx`, `manifest.json`, `SettingsStudio.tsx`: `#060D1F`, `#0C1730`, `#132347`, `#1E3460`, `#2563EB`, `#38BDF8`, serta opsi AMOLED & Light Navy `#F4F8FF` / `#0F2A6B`)
- [x] Bangun `LandingShowcase.tsx` dengan section `#fitur` interaktif (5 tab/kartu fitur + live interactive preview), strip format input, 3 langkah kerja, FAQ, serta jalur masuk 1-klik "Mulai Belajar Gratis" tanpa memutus Google Login maupun Mode Tamu
- [x] Tambahkan bar **Ringkasan Instan & Daftar Konsep** di `ModeWorkspace.tsx` untuk melengkapi rangkaian fitur harian (AI Explain `/api/ai/explain`, CRUD + Catatan Pribadi, Module Switcher, & Keyboard Shortcuts)
- [x] Verifikasi final penuh (`npm run lint`, `npx tsc --noEmit`, `npm run build`, dan `npx playwright test` 5/5 lulus tanpa console error)
