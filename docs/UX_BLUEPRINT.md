# AlbetLearn.ai — UX Blueprint & Clean-Room Feature Audit

Dokumen ini disusun mengikuti metodologi **clean-room `craft-anything`** (*Study → Build → Check → Ready*): menginspeksi pola interaksi, tata letak, dan alur pengguna dari referensi `https://pelajarin.ai/#fitur` (desktop `1440×900` & mobile `390×844`, screenshot tersimpan di `docs/references/`), lalu mengadaptasi prinsip UX terbaik ke identitas **100% original AlbetLearn.ai** dengan tema **Deep Navy (Biru Tua)**.

---

## 1. Ringkasan Audit Referensi (Clean-Room Study)

| Aspek | Pola yang Diamati pada Referensi | Adaptasi Original untuk AlbetLearn.ai |
| --- | --- | --- |
| **Navigasi Atas** | Floating pill navbar bersih (brand kiri, anchor tengah, toggle tema & tombol Masuk kanan). | Floating Deep Navy pill navbar (`#0C1730/90` backdrop blur) dengan anchor `#fitur`, `#format`, `#cara-kerja`, `#faq`, switcher tema cepat (Deep Navy / Light Navy), tombol Masuk, dan CTA **Mulai Belajar Gratis**. |
| **Hero & Nilai Utama** | Headline besar kontras tinggi + 1 CTA utama + live preview antarmuka belajar langsung di bawah hero. | Headline fokus efisiensi kognitif + CTA 1-klik **Mulai Belajar Gratis** + **Coba Modul Demo Instan** + preview interaktif mini workspace (upload → pecahan 5 mode). |
| **Section `#fitur`** | Grid Bento bernomor (`01`–`04`) yang memadukan kartu terang & 1 kartu gelap kontras sebagai sorotan utama, masing-masing memuat ilustrasi/preview mikro UI nyata (bukan sekadar teks). | **Interactive Feature Showcase `#fitur`** bergaya Deep Navy: 5 tab/kartu bernomor (`01`–`05`) yang bisa diklik dengan **live interactive preview** (Upload Multi-Format, Knowledge Graph DAG + FIRe, Active Recall FSRS + Cloze + TTS, Kuis Adaptif 3–30 soal + badge kesulitan, Feynman Socratic + Cram H-1). |
| **Section Format Input** | Deretan kartu bergaya folder warna-warni untuk tiap format input yang didukung. | Strip kartu format bergaya Deep Navy & Sky accent (`#38BDF8`) untuk **PDF, DOCX, TXT/MD, Teks, Foto Catatan** + chip 5 Profil Materi Otomatis (STEM/LaTeX, Programming, Konseptual, Bahasa, Humanities). |
| **Alur Belajar & Tanya AI** | Ringkasan instan + Tutor AI 24/7 yang bisa langsung ditanya dari dalam materi/catatan tanpa pindah konteks. | **Ringkasan Instan & Peta Bab Cepat** di workspace + tombol **"Bingung? Jelaskan Lebih Sederhana"** (`/api/ai/explain`) langsung di Knowledge Graph, Active Recall, dan pembahasan soal salah Kuis. |
| **Struktur Mobile** | Stack vertikal rapi 1 kolom, CTA penuh lebar, tanpa horizontal overflow. | Responsif penuh 390px–1440px, bottom nav safe-area di workspace mobile, tab `#fitur` dapat digulir/diklik nyaman dengan touch target ≥44px. |

---

## 2. Daftar Pola Fitur & Interaksi Unggulan untuk AlbetLearn.ai

1. **Interactive Feature Showcase (`#fitur`)**: Pengunjung langsung melihat dan mencoba pratinjau nyata 5 kekuatan AlbetLearn.ai sebelum masuk workspace.
2. **Ringkasan Instan & Daftar Konsep Cepat di Workspace**: Panel lipat 1-klik di `ModeWorkspace` agar user bisa meninjau ringkasan eksekutif & daftar konsep modul dari mode mana pun tanpa berpindah layar.
3. **AI Tanya Kontekstual (`/api/ai/explain`)**: Penjelasan bahasa awam, analogi sehari-hari, contoh nyata, atau pertanyaan bebas langsung di dalam Knowledge Graph, Active Recall, dan pembahasan soal salah Interleaved Quiz — terhubung ke auto-connect AI router + fallback offline.
4. **Edit Cepat & Catatan Pribadi (CRUD)**: Edit konsep + tambah node manual + catatan pribadi auto-save (`personalNotes`) di Knowledge Graph; edit/hapus/tambah kartu Cloze manual di Active Recall; edit/hapus soal di layar pembahasan Interleaved Quiz.
5. **Alur Workspace Tanpa Hambatan**: Dropdown ganti modul cepat di header, sumber tunggal pengaturan jumlah soal (`quizQuestionCount`), bahasa awam di Settings Studio, Onboarding Cepat 30 detik, dan keyboard shortcuts (`Space`, `1/2/3`, `←`/`→`, `A–D`, `Enter`).

---

## 3. Sistem Desain Biru Tua (*Deep Navy*)

Seluruh warna diatur terpusat melalui CSS custom properties di `src/app/globals.css` agar konsisten di Landing `#fitur`, Focus Home, 5 Mode Belajar, Analitik, Settings Studio, dan Auth Modal (memenuhi kontras WCAG AA ≥ 4.5:1):

| Token | Deep Navy (Default `dark`) | AMOLED Navy (`amoled`) | Light Navy (`light`) |
| --- | --- | --- | --- |
| `--surface-bg` | `#060D1F` | `#020612` | `#F4F8FF` |
| `--surface-panel` | `#0C1730` | `#070E20` | `#FFFFFF` |
| `--surface-elevated` | `#132347` | `#0D1936` | `#E8F0FE` |
| `--surface-hover` | `#1B3160` | `#14264F` | `#DCE8FC` |
| `--border-subtle` | `#1E3460` | `#172A50` | `#CBD9F2` |
| `--border-strong` | `#2E4D8A` | `#27437A` | `#0F2A6B` |
| `--text-primary` | `#F1F5F9` | `#F8FAFC` | `#0B1733` |
| `--text-secondary` | `#94A3B8` | `#A5B4CE` | `#334A75` |
| `--text-muted` | `#64748B` | `#7487A6` | `#526A94` |
| `--accent-bg` | `#2563EB` | `#2563EB` | `#0F2A6B` |
| `--accent-fg` | `#F8FAFC` | `#FFFFFF` | `#FFFFFF` |
| `--highlight` | `#38BDF8` | `#38BDF8` | `#2563EB` |
