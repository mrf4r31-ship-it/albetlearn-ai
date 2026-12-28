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

---

## Milestone 12 (Clean-Room Workspace Upgrade): Bento Grid `#fitur`, 3 Tab Ruang Materi, Split-Screen Tutor AI & Gamifikasi XP
- [x] Upgrade section `#fitur` di `LandingShowcase.tsx` menjadi **Asymmetric Deep Navy Bento Grid** (Kartu `01` lebar *Ringkasan & Catatan Otomatis* dengan visual `184 hal → 6 poin inti`, Kartu `02` tinggi aksen deep slate *Tutor AI 24/7* dengan preview chat interaktif, Kartu `03` *Smart Flashcards FSRS* klik balik depan/belakang, Kartu `04` *Kuis Interaktif Adaptif* dengan indikator `+10 XP`, serta strip 4 mode unggulan *Peta Konsep*, *Podcast AI*, *Blurting*, *Mode H-1*)
- [x] Rampingkan rail navigasi samping `AppShell.tsx`, tambahkan breadcrumb (`Beranda > [Modul] > [Mode]`) di `ModeWorkspace.tsx`, serta badge minimalis **Streak**, **Level**, dan **XP** di header kanan
- [x] Upgrade `AlbetLearnDB` ke v4 (`moduleNotes`, `quickCaptures`, `tutorMessages`, plus `sourceText` pada `StudyModule`) tersinkron penuh dengan `backup.ts` & `cloudSync.ts`, lalu bangun 3 tab baru: **`Catatan`** (`NotesTab.tsx`: auto-generate terstruktur blok `Inti:`, heading bernomor, LaTeX, toolbar `B/I/U`, list, tabel, & **Ekspor PDF** via `@media print`), **`Sumber`** (`SourceTab.tsx`: verifikasi teks sumber asli + highlight pencarian kata kunci), dan **`Tempel`** (`QuickCaptureTab.tsx`: Quick Capture lokal dengan aksi 1-klik *Ubah jadi Flashcard*, *Ubah jadi Soal*, *Jelaskan AI*)
- [x] Bangun **Persistent Split-Screen AI Tutor Sidebar** (`TutorChatSidebar.tsx` + `/api/ai/chat` + fallback offline deterministik): terbuka default di desktop lebar pada mode Catatan/Sumber, menjadi drawer di mobile, menyimpan riwayat obrolan per modul, dan dilengkapi chip pertanyaan cepat
- [x] Implementasikan sistem gamifikasi ringan (`xp`, `level`, `streakDays`, `lastStudyDate`) di `useSettingsStore.ts` (sinkron `backup.ts` & `cloudSync.ts`) beserta `XpToast.tsx` (`+10 XP` kuis benar, `+5 XP` recall/konversi tempel, `+20 XP` selesaikan catatan/sesi)
- [x] Verifikasi visual desktop (`1440×900`) & mobile (`390×844`) bebas horizontal overflow, hapus skrip pengecekan sementara, lalu verifikasi penuh (`npm run lint`, `npx tsc --noEmit`, `npm run build`, dan `npx playwright test` — 100% lulus)

---

## Milestone 13 (4 Metode Belajar Gratis Baru): Podcast 2 Peran, Blurting, Cornell + Mermaid, & Rubrik Esai AI
- [x] **Tab `Podcast` (Audio Dialog 2 Peran)**: Buat endpoint `/api/ai/podcast` (`provider.ts` `gemini-3.5-flash-lite` + fallback lokal) dan `src/components/modes/PodcastMode.tsx` dengan pemutar **Web Speech API** gratis (2 pitch/suara Host & Mentor, Play/Pause, kecepatan `0.8×–1.5×`, lompat segmen, auto-highlight transkrip, & **Simpan Skrip** ke `AlbetLearnDB` v5 `podcastScripts`, sinkron `backup.ts` & `cloudSync.ts`)
- [x] **Mode `Blurting` (Uji Ingatan Kertas Kosong)**: Buat endpoint `/api/ai/blurting` dan `src/components/modes/BlurtingMode.tsx` (pilih node/seluruh modul, timer 3/5 menit, evaluasi 3 kelompok **Sudah Benar**, **Perlu Diperdalam**, **Terlewat**, aksi 1-klik **"Tambahkan yang Terlewat ke Flashcard"**, & reward `+15 XP`)
- [x] **Cornell Notes & Diagram `Mermaid` di Tab `Catatan`**: Instal `mermaid`, bangun `src/components/common/MermaidDiagram.tsx` bertema Deep Navy/Light Navy dengan fallback teks rapi, integrasikan ke `RichContent.tsx`, serta tambahkan mode **Cornell** (kolom kata kunci kiri + tombol *Sembunyikan Isi* untuk uji mandiri + kolom inti kanan + ringkasan bawah) di `NotesTab.tsx`
- [x] **Mode `Esai & Studi Kasus` (Rubrik AI 3 Aspek)**: Buat endpoint `/api/ai/essay-grade` dan tambahkan opsi latihan Uraian/Studi Kasus (2–5 soal) di `InterleavedQuiz.tsx` dengan penilaian AI 3 aspek (*Ketepatan Konsep*, *Kelengkapan Poin*, *Contoh/Penerapan*), skor 0–100, serta feedback perbaikan spesifik
- [x] Daftarkan mode baru ke `ModeWorkspace.tsx`, `AppShell.tsx`, `ModeIcon.tsx`, dan `LandingShowcase.tsx`, tambahkan tes Playwright Milestone 13, pastikan `docs/references/` diabaikan `.gitignore`, dan verifikasi lulus penuh (`npm run lint`, `npx tsc --noEmit`, `npm run build`, `npx playwright test`)

---

## Milestone 14 (Clean Game Feel): Simplifikasi Navigasi, Daily Quests, Boss Fight, Procedural Audio & Tactile Motion
- [x] **Dependensi & Preferensi**: Instal `canvas-confetti` + `@types/canvas-confetti` (beriringan dengan `framer-motion`), tambahkan `soundEnabled`, `soundVolume`, `reducedMotion`, `zenMode`, `streakFreezes`, `earnedBadges`, dan `dailyQuests` di `useSettingsStore.ts` (sinkron `backup.ts` & `cloudSync.ts`), serta tombol **Sound Toggle** & **Mode Zen** di header `AppShell.tsx` dan `SettingsStudio.tsx`
- [x] **Procedural Sound Engine (`src/lib/audio/soundEngine.ts`)**: Engine Web Audio API murni tanpa file mp3 (aman SSR, auto-unlock interaksi pertama) dengan `playTick()`, `playFlip()`, `playCorrect(comboCount)` skala pentatonik (`C5–D5–E5–G5–A5–C6`), `playWrong()`, `playNodeUnlock()`, `playQuestComplete()`, `playLevelUp()`, dan `playTimerTick()`
- [x] **Motion Primitives (`src/components/common/MotionPrimitives.tsx`)**: Komponen `XpFloater`, `AnimatedProgressBar` (dengan hit-shake), `AnimatedProgressRing`, `ComboBadge`, `triggerMinimalConfetti()`, dan `<MotionConfig reducedMotion={...}>` global di `AppShell.tsx`
- [x] **Simplifikasi Navigasi & Focus Flow**: Rapikan rail samping menjadi 4 mode inti (**Belajar**, **Catatan**, **Kuis**, **Flashcard**) + grup collapsible **Studio** (**Podcast**, **Blurting**, **Esai**, **Mode H-1**, **Sumber**, **Tempel**) dengan indikator `layoutId`, tambahkan kartu **“Lanjut Belajar · 3 Menit”** di `FocusHome.tsx`, serta **Zen Mode** (shortcut `Z` & tombol keluar jelas)
- [x] **Gamifikasi Nyata (Combo, Daily Quests, Boss Fight & Skill Tree)**: Implementasikan Combo Multiplier (`×1`–`×4`), Streak Freeze (maks 2), **Daily Quests** 3 misi harian reset otomatis di `FocusHome.tsx`, **Mode Boss Fight** (`8–10` soal node terlemah dengan **Boss HP Bar** hit-shake + **Rank S/A/B** & confetti) di `InterleavedQuiz.tsx`, serta **Skill Tree Visual** (*Terkunci* / *Aktif* / *Mastered* + efek *ripple* & `playNodeUnlock()`) di `KnowledgeGraph.tsx`
- [x] **Interaksi Tactile per Mode**: Animasi **3D spring flip** + drag/swipe (`← Lupa`, `↑ Ragu`, `→ Paham`) dengan directional tint pada `ActiveRecall.tsx`, `XpFloater` + micro-shake salah + transisi slide-fade di `InterleavedQuiz.tsx`, serta indikator geser `layoutId` pada tab/filter
- [x] **Verifikasi Penuh**: Audit visual desktop (`1440×900`) & mobile (`390×844`) tanpa overflow, 0 error SSR/hydration, serta lulus penuh `npm run lint`, `npx tsc --noEmit`, `npm run build`, dan `npx playwright test`

---

## Milestone 15 (AlbetLearn.ai v2.6): Kontrol Materi Aman & Healthy Study Addiction Loop
- [x] **Hapus Materi Aman, Rename, Folder & Pin Favorit**: Bangun `ModuleManageModals.tsx` (`DeleteModuleConfirmModal` + `EditModuleModal`), tampilkan tombol Hapus/Edit/Pin langsung di setiap kartu modul `FocusHome.tsx` & `UploadHub.tsx`, tambahkan filter Folder/Disematkan, perbarui `StudyModule` (`folder`, `pinned`, `examDate`) di `dexie.ts` & `backup.ts`, serta lengkapi `deleteModuleCascade` dengan pembersihan arsip cloud Supabase Storage
- [x] **Kesegaran Memori (*Memory Decay Meter*) & Pangkat Modul**: Hitung kesegaran memori per modul dari jadwal FSRS (*Segar / Mulai Pudar / Rawan Lupa*) dengan tombol 1-klik **"Segarkan"**, serta tampilkan pangkat visual modul (*Pemula → Bronze → Silver → Gold → Diamond*)
- [x] **Klinik Salah (*Revenge Mode*) & Tantangan Kilat `Blitz 60s`**: Kumpulkan soal yang pernah salah ke kartu **Klinik Salah** di `FocusHome.tsx` (`+15 XP` & lunas otomatis saat terjawab benar), serta tambahkan mode **Blitz 60s** (1-klik langsung lanjut, combo multiplier `×1–×4`, rekor pribadi `PB` per modul tersimpan di `useSettingsStore.ts`) di `InterleavedQuiz.tsx`
- [x] **Session Dopamine Recap & Pomodoro Timer Terintegrasi**: Bangun `SessionRecapCard.tsx` untuk rekap akhir sesi (XP, akurasi, rekor combo, PB, progres Daily Quest, & tombol lanjut tanpa jalan buntu) di Kuis/Blitz/Revenge/Flashcard, serta `PomodoroPill.tsx` (`15/25/50` mnt, `+25 XP`/siklus) menyatu di header & `Zen Mode`
- [x] **Game-Grade RPG/Arcade UI/UX**: Sistem tombol 3D pushable (`.game-btn-primary/amber/crimson/cyan/emerald`), ubin opsi keycap (`.game-option-tile`), kartu foil koleksi (`.game-card-foil`) pada Flashcard & Modul, **Player RPG Card** (`Novice → Grandmaster` + XP bar + trofi) di sidebar, **Trophy Shelf** di `FocusHome.tsx`, serta **Boss Encounter HUD** berfase (*Fase 1–3*) dengan aura emblem
- [x] **Penyederhanaan Istilah UI & Verifikasi Penuh**: Gunakan bahasa awam di Focus Home (*Siap Disegarkan*, *Daya Ingat*, *Perlu Koreksi*, *Paham %*), tambahkan tes E2E Milestone 15, audit visual desktop & mobile tanpa overflow, serta lulus `npm run lint`, `npx tsc --noEmit`, `npm run build`, dan `npx playwright test` (9/9 tes lulus)

---

## Milestone 16 (AlbetLearn.ai v2.7): Belajar Lebih Dalam, Jujur & Nyata (Solusi Kelemahan Pedagogis & Teknis)
- [x] **Mode Uji Jujur (Ketik Dulu) & Anti-Farming Blitz**: Tambahkan toggle `Uji Jujur` di `ActiveRecall.tsx` (ketik jawaban sebelum buka kartu + perbandingan berdampingan dengan skor kecocokan kata kunci) serta prioritas soal `correctCount` terendah & batas bonus XP Blitz 3 ronde/hari di `InterleavedQuiz.tsx` & `useSettingsStore.ts`
- [x] **Bedah Soal *Step-by-Step* & Coretan Hitung**: Buat endpoint `/api/ai/solve-steps` (`generateObject` + Zod + fallback lokal) dan `StepSolverModal.tsx` (terpasang di `UploadHub.tsx` & `TutorChatSidebar.tsx`) yang memandu soal 1 langkah per waktu, plus papan **Coretan Hitung** bersimbol matematika di `InterleavedQuiz.tsx`
- [x] **Input Link YouTube / Artikel Web & Deteksi Diagram PDF Campuran**: Buat `/api/ingest/url` (ekstrak transkrip YouTube publik & teks artikel web + proteksi SSRF) di tab baru **Link URL** `UploadHub.tsx`, serta deteksi otomatis halaman bergambar pada PDF campuran (`getOperatorList()`) di `document.ts` untuk dikirim ke Gemini Vision bersama teks
- [x] **Pengingat Kalender `.ics` & Pengaman Data Mode Tamu**: Buat `src/lib/calendar/icsExport.ts` (unduh jadwal review FSRS H+2/H+4/H+7 + opsional tanggal ujian ke kalender HP/Google Calendar) serta banner pengaman data halus di `FocusHome.tsx` bagi pengguna Mode Tamu dengan progres besar
- [x] **Suara Neural Podcast & Berbagi Modul Teman**: Upgrade `PodcastMode.tsx` agar memprioritaskan suara *Natural/Online/Google* + dropdown pilih suara Host & Mentor, serta buat `src/lib/db/moduleShare.ts` untuk ekspor/impor 1 modul (`.albetlearn.json`) di `FocusHome.tsx` & `UploadHub.tsx`
- [x] **Hotfix Produksi PDF & OAuth**: Beralih ke `pdfjs-dist/legacy/build/pdf.mjs` + worker legacy (`public/pdf.worker.min.mjs?v=legacy5`) + polyfill `Uint8Array.prototype.toHex` untuk memperbaiki `a.toHex is not a function` di browser Chrome/Safari lama, serta menambahkan pre-check status provider (`/auth/v1/settings`) di `AuthProvider.tsx` agar tombol Login Google menampilkan pesan panduan ramah bila provider belum diaktifkan di Supabase Dashboard
- [x] **Verifikasi Penuh**: Tambahkan tes E2E Milestone 16 (10/10 tes lulus), audit visual, serta lulus `npm run lint`, `npx tsc --noEmit`, `npm run build`, dan `npx playwright test`

---

## Milestone 17 (AlbetLearn.ai v2.8): Sistem Rank Game (Iron → Mythic), Exam Countdown Planner, Multi-Source & Tryout CBT
- [x] **Sistem Rank Game Berjenjang (`src/lib/gamification/ranks.ts`, `RankBadge.tsx`, `RankLadderModal.tsx`)**: 8 tier kompetitif (**Iron, Bronze, Silver, Gold, Platinum, Diamond, Master** dengan sub-divisi `III → II → I` + **Mythic ★1..∞** tak terbatas), poin liga `0–100 LP`, crest SVG kustom per tier, kartu Rank klik-langsung di sidebar & Focus Home, modal **Tangga Liga Rank**, serta perayaan **RANK UP!** otomatis (audio + confetti) di `XpToast.tsx` & `useSettingsStore.ts`
- [x] **Exam Countdown Daily Plan & FSRS Exam Cap (`src/lib/cognitive/examPlanner.ts`, `fsrs.ts`)**: Atur tanggal ujian per modul langsung di modal Edit Materi → tampilkan **Rencana Belajar Mundur Ujian (H-X)** lengkap dengan target harian (kartu/bab/soal/menit) & pemadatan otomatis jadwal FSRS agar review tidak pernah melewati hari H ujian
- [x] **Multi-Source Modul & Multi-Foto Papan Tulis (`modulePersistence.ts`, `UploadHub.tsx`)**: Tambahkan pilihan **"Gabungkan ke Modul yang Ada"** (`appendSourceToModuleInDb`) untuk menggabungkan banyak PDF/PPTX/DOCX/URL/foto ke 1 mata kuliah tanpa menghapus progres lama, serta dukung unggah hingga **5 foto papan tulis/catatan sekaligus**
- [x] **Simulasi Tryout CBT Lintas Modul (`CbtTryoutModal.tsx`)**: Simulasi ujian berwaktu lintas modul (semua modul atau per Folder/Mata Kuliah) tanpa bocoran tengah jalan, dilengkapi **Peta Nomor Soal**, tanda **Ragu-ragu**, rapor skor & grade (`S/A/B/C`), analisis kelemahan per modul, bonus Rank XP (`+60 XP`), serta integrasi otomatis soal salah ke **Klinik Salah**
- [x] **Smart Backlog Recovery & Kutipan Sumber Klik-Langsung**: Banner **Mode Cicil Ringan (10 Kartu Terpenting)** saat tumpukan jatuh tempo `>= 15` kartu, serta tombol **"Sumber"** di kartu Active Recall yang langsung membuka tab `Sumber` dengan kata kunci tersorot otomatis
- [x] **Verifikasi Penuh**: Tambahkan tes E2E Milestone 17 (11/11 tes lulus), lalu verifikasi `npm run lint`, `npx tsc --noEmit`, `npm run build`, dan `npx playwright test`

---

## Milestone 18 (Craft-Anything Clean-Room Interactive Upgrade): Live Workspace Simulator, Highlight-to-Ask, Tutor Aktif & Command Bar `Ctrl+K`
- [x] **Live Interactive Workspace Simulator di Landing (`LiveWorkspacePreview.tsx`, `LandingShowcase.tsx`)**: Pengunjung dapat langsung mencoba 3 materi demo (*PDF Biologi*, *Slide Fisika*, *YouTube Coding*) melintasi 4 tab aktif (**Catatan + Highlight-to-Ask**, **Flashcard 3D Flip**, **Kuis +10 XP**, dan **Tutor AI**) tanpa perlu login
- [x] **Highlight-to-Ask Floating Toolbar (`SelectionActionBar.tsx`)**: Blok kalimat/rumus mana saja di tab **Catatan** maupun **Sumber** untuk memunculkan toolbar melayang (*Tanya Tutor*, *Simpelkan*, *+ Flashcard FSRS*, *Simpan Tempel*)
- [x] **Tutor AI Split-Screen Lebih Hidup (`TutorChatSidebar.tsx`)**: Efek *typing reveal* bertahap pada balasan baru, tombol aksi langsung **`+ Flashcard`** & **`Cek Sumber`** di bawah tiap balasan AI, serta toggle pelebaran panel desktop (`340px ↔ 440px`)
- [x] **Quick Command Palette `Ctrl + K` (`CommandPaletteModal.tsx`, `AppShell.tsx`)**: Pencarian & navigasi keyboard instan ke semua modul, bab/konsep, mode belajar, Tangga Rank, Boss Fight, Blitz 60s, dan Settings
- [x] **Uji Paham Kilat (*Inline Quick Check*) di Tab Catatan (`NotesTab.tsx`)**: 3 soal cek pemahaman langsung di bawah catatan (`+10 Rank XP`, efek suara, & pembahasan instan tanpa pindah tab)
- [x] **Verifikasi Clean-Room (`Check → Ready`)**: Audit screenshot visual desktop (`1440×900`) & mobile (`390×844`), `npm run lint`, `npx tsc --noEmit`, `npm run build`, dan tes Playwright E2E Milestone 18 lulus penuh
