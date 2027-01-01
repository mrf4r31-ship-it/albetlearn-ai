# PRD UI/UX — AlbetLearn.ai (v2.9)

> **Product Requirements Document khusus Desain & Rekayasa UI/UX**
> Panduan tunggal untuk merancang, mengaudit, memperbarui, dan memverifikasi antarmuka **AlbetLearn.ai** (*Adaptive Offline-First AI Learning*) menggunakan sistem desain `ui-ux-pro-max` dan verifikasi otomatis `e2e`.
>
> **Referensi Pendamping:**
> - Design System Master: [`design-system/albetlearn-ai/MASTER.md`](../design-system/albetlearn-ai/MASTER.md)
> - CSS Tokens: [`design-system/albetlearn-ai/tokens.css`](../design-system/albetlearn-ai/tokens.css)
> - Global Theme & HUD CSS: [`src/app/globals.css`](../src/app/globals.css)
> - Automated E2E Suite: [`tests/albetlearn.e2e.ts`](../tests/albetlearn.e2e.ts)

---

## 1. Visi Produk, Persona & Prinsip UX

### 1.1 Identitas & Nilai Utama
- **Nama Produk:** AlbetLearn.ai v2.9 (*Adaptive Offline-First AI Learning*)
- **Esensi Pengalaman:** Mengubah dokumen mentah (PDF, DOCX, TXT/MD, foto catatan, teks tempel) menjadi **sistem penguasaan aktif** berbasis kognitif (Knowledge Graph FIRe, Active Recall FSRS, Kuis Adaptif BKT, Feynman Voice, Cram H-1, Podcast AI, Blurting) dengan nuansa **Clean Study RPG + AI-Native UI** yang tetap tenang, cepat, dan nyaman dipakai berjam-jam.
- **Zero-Friction & Offline-First:** Langsung bisa dipakai tanpa login dan tanpa API key (IndexedDB `AlbetLearnDB` + Smart Engine Lokal), dengan opsi sinkronisasi Google Cloud.

### 1.2 Target Persona Utama

| Persona | Konteks Penggunaan | Kebutuhan UX Utama | Hambatan yang Harus Dihindari |
| --- | --- | --- | --- |
| **Mahasiswa Kebut Ujian (H-1)** | Belajar malam hari di laptop/HP, waktu sempit, materi ratusan halaman | Akses 1-klik ke ringkasan inti, Flashcard due, Mode H-1, dan Mode Zen (`Z`) | Navigasi berlapis, warna silau di malam hari, loading tanpa feedback |
| **Pelajar Mastery Rutin** | Belajar harian 15–30 menit untuk mempertahankan streak & retensi | Peta prasyarat visual (*Skill Archipelago*), progress bar kesiapan, XP/Rank/Daily Quests | Kehilangan jejak konsep mana yang harus dipelajari berikutnya |
| **Pembelajar Visual & Auditori** | Sambil commute atau butuh penjelasan ulang bahasa sederhana | Podcast AI 2 peran, Tutor AI kontekstual, Makima AI Studio, diagram Mermaid & LaTeX | Teks dinding panjang tanpa hierarki, audio/control yang sulit ditekan di mobile |

### 1.3 Lima Prinsip Desain AlbetLearn.ai
1. **Clarity over Chrome:** Maksimal 5 item navigasi utama dan maksimal 5 kontrol di top HUD; sembunyikan pengaturan kompleks di balik *progressive disclosure*.
2. **Focus-First Deep Navy:** Kontras tinggi WCAG AA (≥ 4.5:1) di mode Dark, AMOLED, dan Light Navy agar mata nyaman untuk sesi belajar panjang.
3. **Tactile RPG Motivation (Tanpa Norak):** Umpan balik progres nyata (XP, Streak, Rank Tier, Mastery %, micro-press 3D subtle) yang mendukung kebiasaan belajar tanpa mengganggu konsentrasi baca.
4. **Immediate Feedback:** Setiap aksi menampilkan respon visual <100ms (`active` state, spinner/disabled pada aksi async, toast non-blocking).
5. **Accessible & Keyboard-First:** Dapat dioperasikan penuh lewat keyboard (`Tab`, `Ctrl+K`, `Z`, shortcut belajar) dan nyaman di layar sentuh mobile (`375px+`, target sentuh ≥44px).

---

## 2. Arsitektur Informasi (IA) & Peta Layar

### 2.1 Diagram Alur Navigasi Utama

```mermaid
flowchart LR
    L["Landing Showcase (/)"] -->|"Mulai Belajar Gratis"| OB["Onboarding Cepat 30s (First-Run Modal)"]
    L -->|"Coba Modul Demo Instan"| OB2["Onboarding / Masuk Workspace"]
    OB --> H["Beranda (FocusHome)"]
    OB2 --> B["Belajar (ModeWorkspace: Peta Konsep)"]

    subgraph Shell["Workspace AppShell (Desktop Sidebar 232px / Mobile Bottom Nav 5 Item)"]
        H["1. Beranda\nFocusHome"]
        M["2. Materi\nUnggah & Modul | Sumber | Tempel"]
        B["3. Belajar\nPeta | Catatan | Flashcard | Kuis | Boss | Lainnya"]
        MK["4. Makima\nMakima AI Studio"]
        P["5. Progres\nStudy Analytics"]
    end

    Shell --> CP["Command Palette (Ctrl+K)"]
    Shell --> RL["Rank Ladder Modal"]
    Shell --> ST["Settings Studio (4 Tab Slide-Over)"]
    Shell --> AU["Auth Modal (Guest / Google)"]
    B --> TU["Tutor AI Sidebar (Kontekstual)"]
    Shell --> MC["Makima Companion Layer (Opsional)"]
```

### 2.2 Inventaris Layar & Permukaan UI (Screen Inventory)

| ID | Layar / Permukaan | Komponen Utama | Tujuan Utama Pengguna |
| --- | --- | --- | --- |
| **S01** | Landing Showcase | `LandingShowcase.tsx`, `LiveWorkspacePreview.tsx` | Memahami nilai produk, mencoba demo bento interaktif (Ringkasan, Tutor AI, Flashcard, Kuis), ganti tema, masuk workspace / muat demo |
| **S02** | Onboarding Cepat | `QuickOnboardingModal.tsx` | Memilih preset tujuan belajar dalam 1 klik (Kebut Ujian H-1, Mastery Penuh, Bahasa, Pemrograman) atau Lewati |
| **S03** | Beranda (*Focus Home*) | `FocusHome.tsx` | Dashboard harian: kartu jatuh tempo lintas modul, Daily Quests (+50 XP), Streak & Liga, Smart Continue, dan daftar Stage/Modul |
| **S04** | Materi | `UploadHub.tsx`, `SourceTab.tsx`, `QuickCaptureTab.tsx` | 3 sub-tab: **Unggah & Modul** (PDF/DOCX/TXT/MD/Foto/URL/Teks + kelola modul), **Sumber** (verifikasi teks asli), **Tempel** (quick capture -> flashcard/kuis) |
| **S05** | Belajar (*Mode Workspace*) | `ModeWorkspace.tsx` + `modes/*` | Ruang belajar inti dengan tab horizontal: **Peta** (`KnowledgeGraph`), **Catatan** (`NotesTab`), **Flashcard** (`ActiveRecall`), **Kuis** (`InterleavedQuiz`), **Boss** (preset Boss Fight), plus dropdown **Lainnya** (`Podcast`, `Blurting`, `Feynman`, `Mode H-1`), tombol **Ringkasan**, dan **Tutor AI** |
| **S06** | Makima AI Studio | `MakimaAiStudio.tsx` | Studio chat, suara/TTS, ekspresi/avatar VRM/2D, dan kontrol pendamping AI kontekstual |
| **S07** | Progres (*Analytics*) | `StudyAnalytics.tsx` | Statistik retensi memori, Topik Rawan Lupa (*at-risk nodes*), kalibrasi keyakinan, dan aksi latihan cepat |
| **M01** | Settings Studio | `SettingsStudio.tsx` | Slide-over auto-save 4 tab: **Umum** (`general`), **Belajar** (`study`), **Makima** (`makima`), **Lanjutan** (`advanced` — BKT, FSRS, FIRe, backup/restore JSON) |
| **M02** | Command Palette | `CommandPaletteModal.tsx` | Lompat cepat (`Ctrl+K`) ke modul, konsep, mode belajar, Boss/Blitz, Zen Mode, dan pengaturan |
| **M03** | Rank Ladder & Gamifikasi | `RankLadderModal.tsx`, `XpToast.tsx`, `PomodoroPill.tsx` | Melihat progres liga/divisi, streak freeze, badge, XP toast, dan timer fokus Pomodoro 25:00 |
| **M04** | Auth & Account Menu | `AuthModal.tsx`, `AccountMenu.tsx` | Mode Tamu / Login Google & Email, status AI Cloud & kuota harian, toggle Mode Zen, kembali ke Landing |

---

## 3. Alur Pengguna Inti (Core User Journeys)

### Journey A — Pengunjung Baru -> Momen "Aha!" (< 30 Detik)
1. Buka `/` (**Landing Showcase**) -> baca headline + coba preview bento interaktif bila ingin.
2. Klik **Coba Modul Demo Instan** (atau **Mulai Belajar Gratis**).
3. Muncul **Onboarding Cepat 30 Detik** -> pilih 1 preset atau klik **Lewati**.
4. Masuk langsung ke workspace (**Belajar -> Peta Konsep** jika dari Demo, atau **Beranda** jika Mulai Gratis) dengan panduan langkah berikutnya (*Prioritas Konsep Berikutnya*).

### Journey B — Unggah Materi -> Belajar Terarah
1. Buka tab **Materi** -> **Unggah & Modul** -> unggah PDF/DOCX/Foto/Teks.
2. Pilih kedalaman/profil materi -> sistem memecah dokumen menjadi node Peta Konsep, Catatan, Flashcard FSRS, dan Soal Kuis.
3. Pindah ke tab **Belajar** -> pelajari konsep terbuka di **Peta**, baca **Catatan**, uji ingatan di **Flashcard**, dan taklukkan **Kuis / Boss**.
4. Jika bingung, klik **Tutor AI** atau *Jelaskan Lebih Sederhana* tanpa meninggalkan layar aktif.

### Journey C — Mode Fokus & Kebut Ujian
1. Tekan `Z` (atau menu `⋯ -> Mode Zen`) untuk menyembunyikan sidebar dan bottom nav.
2. Aktifkan **Pomodoro** di top HUD.
3. Jalankan sesi **Flashcard** / **Mode H-1** / **Blurting**.
4. Keluar Zen via tombol melayang **Keluar Zen (Z)** di kiri bawah.

---

## 4. Sistem Desain & Token Visual (`ui-ux-pro-max`)

### 4.1 Palet Warna Semantik (WCAG AA ≥ 4.5:1)

| Peran Token | CSS Variable | Deep Navy (`dark` — Default) | AMOLED (`amoled`) | Light Navy (`light`) | Pemakaian |
| --- | --- | --- | --- | --- | --- |
| Latar Utama | `--surface-bg` | `#060d1f` | `#020612` | `#f4f8ff` | Canvas halaman & body |
| Panel / Kartu | `--surface-panel` | `#0c1730` | `#070e20` | `#ffffff` | Sidebar, kartu konten, modal |
| Permukaan Terangkat | `--surface-elevated` | `#132347` | `#0d1936` | `#edf3fe` | Sub-kartu, input, chip |
| Hover Surface | `--surface-hover` | `#1b3160` | `#14264f` | `#e1ebfc` | State hover item daftar/tombol |
| Teks Utama | `--text-primary` | `#f1f5f9` | `#f8fafc` | `#0b1733` | Heading, isi utama, label aktif |
| Teks Sekunder | `--text-secondary` | `#cbd5e1` | `#cbd5e1` | `#334a75` | Deskripsi, subjudul |
| Teks Muted | `--text-muted` | `#94a3b8` | `#94a3b8` | `#475d87` | Metadata, hint, timestamp |
| Aksi Utama (CTA) | `--accent-bg` | `#2563eb` | `#2563eb` | `#2563eb` | Tombol primer, tab aktif |
| Teks di atas CTA | `--accent-fg` | `#f8fafc` | `#ffffff` | `#ffffff` | Label tombol primer |
| Highlight / Cyan | `--highlight` | `#38bdf8` | `#38bdf8` | `#0284c7` | Indikator aktif, tautan aksen, badge |
| Focus Ring | `--focus-ring` | `#38bdf8` | `#38bdf8` | `#2563eb` | Ring `:focus-visible` 2px offset 2px |
| Status Sukses | `--status-ok` | `#22c55e` | `#4ade80` | `#15803d` | Mastered, jawaban benar, koneksi OK |
| Status Peringatan | `--status-warn` | `#f59e0b` | `#fbbf24` | `#b45309` | Streak, kartu due, perhatian |
| Status Bahaya | `--status-danger` | `#ef4444` | `#f87171` | `#dc2626` | Error, hapus data, Boss/HP kritis |

> **Aturan Warna:** Jangan pernah memakai raw hex sembarangan di komponen baru jika sudah ada token semantik, dan jangan menyampaikan status (benar/salah/terkunci) hanya dengan warna — selalu sertakan ikon Lucide atau teks label.

### 4.2 Tipografi & Keterbacaan
- **Font Sans (`--font-sans`):** `Inter` / system UI sans-serif modern.
- **Font Mono (`--font-mono`):** Untuk badge teknikal, shortcut `Ctrl K`, angka XP/Level/Streak/Timer, dan kode.
- **Skala Ukuran Dinamis (`html[data-text-size]`):** `sm` (`14px`) · `md` (`16px`, default) · `lg` (`18px`).
- **Aturan Wajib:**
  - `h1, h2, h3` menggunakan `text-wrap: balance`.
  - Angka yang berubah dinamis (XP, Streak, Level, Timer, Persentase Kesiapan) wajib memakai `tabular-nums` agar layout tidak bergeser.
  - Konten baca panjang (Catatan, Ringkasan, Penjelasan AI) idealnya dibatasi lebar `60–75ch` dengan `line-height: 1.5–1.7`.

### 4.3 Sistem Komponen & Permukaan HUD (`src/app/globals.css`)
- **Panel & Kartu:** `.game-hud-panel` (panel bevel halus), `.game-hero-banner` (banner misi utama dengan corner ticks), `.game-stage-card` (kartu modul interaktif dengan hover lift `-2px`), `.game-card-foil` (flashcard collectible).
- **Navigasi & Tab:** `.game-tab-tray` + `.game-tab-active` untuk segmented control / sub-tab; `.game-hud-pill` untuk kapsul kontrol topbar.
- **Tombol Taktil:** `.game-btn-primary` (aksi utama), `.game-btn-cyan` (aksi AI/sekunder), `.game-btn-amber` (reward/highlight), `.game-btn-crimson` (Boss/destruktif), `.game-btn-emerald` (konfirmasi/lulus), `.game-option-tile` (opsi jawaban kuis).
- **Ikonografi:** Eksklusif menggunakan **Lucide React** (`strokeWidth` konsisten `1.9–2.4`). Hindari emoji sebagai ikon navigasi/tombol UI.

---

## 5. Spesifikasi Layout & Responsivitas

### 5.1 Breakpoint Resmi
| Breakpoint | Lebar | Pola Layout |
| --- | --- | --- |
| **Mobile** | `375px – 767px` | 1 kolom, tanpa sidebar, **Mobile Bottom Nav** fixed 5 item (`min-h-[46px]`, padding `env(safe-area-inset-bottom)`), konten utama diberi `pb-20` |
| **Tablet** | `768px – 1023px` | Sidebar desktop muncul (`232px`), grid kartu 2 kolom, tombol Cari icon-only |
| **Laptop** | `1024px – 1279px` | Sidebar `232px` + Top HUD `56px` (`h-14`), Bento grid & workspace penuh |
| **Desktop** | `1280px – 1440px+` | Label teks + shortcut `Ctrl K` tampil di Top HUD, max container `max-w-5xl` / `max-w-6xl` |

### 5.2 Anatomi Kerangka Workspace (`AppShell`)
- **Sidebar Kiri (Desktop `md:`):** Lebar tetap `232px`.
  - Atas (`h-14`): Brand emblem `AlbetLearn.ai · Study RPG`.
  - Tengah: 5 item navigasi (`Beranda`, `Materi` + badge jumlah modul, `Belajar`, `Makima`, `Progres`) dengan indikator bar aktif di kiri + `aria-current="page"`.
  - Bawah: Kartu Rank RPG (`LV`, `XP`, progress bar divisi) + tombol `Pengaturan`.
- **Top HUD Bar (`h-14`, sticky `z-30`):**
  - Kiri: Dropdown pilih modul aktif (`max-w-[250px]`, truncate aman) atau status `Belum ada modul`.
  - Kanan (maksimal 5 kontrol): `Cari (Ctrl+K)`, kapsul `Streak · XP`, `Pomodoro`, `Suara/Mute`, dan menu `⋯` (`AccountMenu`).
- **Main Content (`<main id="main-content">`):** Bebas horizontal overflow (`overflow-x: clip`), mendukung Mode Zen (menyembunyikan sidebar & bottom nav, menampilkan pil **Keluar Zen (Z)**).

---

## 6. Matriks State Komponen & Edge Cases

Setiap layar atau komponen baru **wajib** merancang 6 state berikut sebelum dianggap siap:

| State | Ketentuan Desain UI/UX |
| --- | --- |
| **Empty State** | Pesan ramah + 1 CTA primer jelas (contoh: "Belum ada stage materi tersimpan" -> tombol **Muat Modul Demo** / **Unggah Materi**) |
| **Loading / Async** | Tombol masuk state `disabled` + label progres ("Menyiapkan Modul Demo...") atau skeleton dengan tinggi tetap (hindari CLS / layout jump) |
| **Error / Offline** | Banner/inline alert dekat sumber masalah dengan ikon `AlertCircle`, bahasa manusiawi, dan jalur pemulihan (*Coba Lagi* atau fallback *Smart Engine Lokal*) |
| **Hover & Active** | Transisi halus `120–200ms`, `cursor: pointer`, feedback tekan taktil (`translateY`), tidak bergantung pada hover saja untuk fungsi penting |
| **Focus (Keyboard)** | Ring `:focus-visible` 2px `--focus-ring` dengan `offset: 2px`; elemen fokus tidak boleh tertutup sticky header (`scroll-margin-top: 5rem`) |
| **Reduced Motion** | Saat OS `prefers-reduced-motion: reduce` atau `data-reduced-motion="true"`, matikan animasi dekoratif & transisi panjang |

---

## 7. Standar Aksesibilitas & Interaksi (WCAG 2.2 AA)

Checklist wajib sebelum merilis perubahan UI:
- [ ] **Skip Link & Landmark:** Ada tautan `Lewati ke konten utama` menuju `<main id="main-content">`, serta pemisahan `<header>`, `<nav>`, `<main>`, `<footer>`.
- [ ] **Kontras Teks:** Minimal `4.5:1` untuk teks normal dan `3:1` untuk teks besar / elemen grafis pada seluruh tema (`dark`, `amoled`, `light`).
- [ ] **Label Aksesibel:** Semua tombol ikon memiliki `aria-label`; ikon dekoratif di sebelah teks memiliki `aria-hidden="true"`.
- [ ] **State ARIA:** `aria-current="page"` pada navigasi aktif; `aria-expanded` & `aria-controls` pada akordeon/dropdown; `aria-selected` pada tab; `role="dialog" aria-modal="true"` pada modal.
- [ ] **Ergonomi Sentuh:** `touch-action: manipulation`, target sentuh mobile ≥ `44×44px`, jarak antar target minimal `8px`, tanpa scroll horizontal di `375px`.
- [ ] **Pintasan Keyboard Konsisten:** `Ctrl/Cmd + K` (Command Palette), `Z` (Zen Mode, nonaktif saat fokus di input), `Esc` (tutup modal/drawer), plus shortcut mode belajar (`Space`, `1/2/3`, `A–D`, `←`/`→`).

---

## 8. Alur Kerja Desain & Verifikasi Otomatis

Gunakan 2 skill yang terpasang di project ini secara berurutan pada setiap iterasi UI/UX:

### Tahap 1 — Riset & Spesifikasi UI dengan `ui-ux-pro-max`
1. Cek aturan global di [`design-system/albetlearn-ai/MASTER.md`](../design-system/albetlearn-ai/MASTER.md).
2. Jika mendesain halaman baru atau memperbaiki komponen spesifik, jalankan query terarah:
   ```powershell
   # Cari panduan UX / aksesibilitas spesifik
   python .agents/skills/ui-ux-pro-max/scripts/search.py "<topik>" --domain ux

   # Cari panduan stack Next.js / Tailwind
   python .agents/skills/ui-ux-pro-max/scripts/search.py "<topik>" --stack nextjs
   python .agents/skills/ui-ux-pro-max/scripts/search.py "<topik>" --stack html-tailwind

   # Buat override khusus halaman (mis. analytics, flashcards)
   python .agents/skills/ui-ux-pro-max/scripts/search.py "<query halaman>" --design-system --page "analytics" -p "AlbetLearn AI"
   ```

### Tahap 2 — Implementasi & Cek Build
```powershell
npx tsc --noEmit
npm run lint
npm run build
```

### Tahap 3 — Verifikasi Visual & Interaksi Nyata dengan `e2e`
```powershell
# Pastikan environment & browser siap
npx e2e doctor

# Jalankan seluruh suite E2E AlbetLearn.ai
npm run test:e2e

# Jalankan satu test spesifik saat memperbaiki bug UI
npx e2e run tests/albetlearn.e2e.ts:9 --action-timeout 5000
```
- Jika ada test gagal, baca trace lengkap + screenshot di `.e2e/results/<nama-test>/trace.md` sebelum mengubah kode.
- Setiap alur UI baru yang penting (mis. modal baru, mode belajar baru, perubahan navigasi) wajib disertai minimal 1 test perilaku di [`tests/albetlearn.e2e.ts`](../tests/albetlearn.e2e.ts) (atau file `tests/<fitur>.e2e.ts` baru).

---

## 9. Definition of Done (DoD) Desain UI/UX

Sebuah fitur atau redesign UI/UX di **AlbetLearn.ai** dinyatakan **Selesai (Ready)** jika:
1. Konsisten dengan token & komponen di [`design-system/albetlearn-ai/MASTER.md`](../design-system/albetlearn-ai/MASTER.md) pada tema **Deep Navy**, **AMOLED**, dan **Light Navy**.
2. Bebas overflow horizontal dan tetap nyaman di viewport **375px**, **768px**, **1024px**, dan **1440px**.
3. Memenuhi seluruh checklist aksesibilitas (Bagian 7) termasuk keyboard focus dan reduced motion.
4. Lulus `npx tsc --noEmit`, `npm run lint`, `npm run build`, dan `npm run test:e2e` tanpa error.
