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
