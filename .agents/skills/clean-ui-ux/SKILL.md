---
name: clean-ui-ux
description: >-
  Panduan operasional desain dan implementasi UI/UX yang bersih, ramah pemula,
  dan bebas pola klise AI (anti-AI slop). Aktifkan saat membuat komponen atau
  halaman baru, melakukan redesign UI, merapikan layout dashboard,
  menyederhanakan alur form/login/navigasi, atau melakukan audit kualitas UI/UX
  di React, Next.js, Tailwind, CSS, maupun web app biasa.
---

# Clean UI/UX — Panduan Desain Bersih & Anti-AI Slop

Aturan kerja terukur untuk menghasilkan antarmuka yang langsung dipahami
pengguna (termasuk pemula), cepat dipakai, dan bebas dekorasi klise. Semua
keputusan visual harus punya alasan fungsional yang bisa diukur.

---

## 1. Prinsip Utama: Simplicity & Usability First

### 1.1 3-Second Clarity Test
Dalam 3 detik pertama membuka layar, pengguna harus langsung mengetahui tiga hal
tanpa membaca penjelasan panjang:
1. **Lokasi:** Sedang berada di halaman atau bagian mana (judul/indikator aktif jelas).
2. **Prioritas:** Informasi atau tugas apa yang paling penting saat ini.
3. **Aksi:** Tombol mana yang harus ditekan berikutnya.

Jika salah satu butuh pencarian visual lebih dari 3 detik, kurangi elemen
pendamping sampai fokus utama kembali menonjol.

### 1.2 Progressive Disclosure
- Tampilkan hanya data inti dan 1–2 aksi paling sering dipakai di layar awal.
- Pindahkan kontrol lanjutan, filter multi-kriteria, parameter teknis, dan opsi
  yang jarang disentuh ke dalam **tab sekunder**, **popover**, **modal**, atau
  **collapsible drawer** dengan label pembuka yang eksplisit (mis. `"Filter lanjutan"`).
- Jangan memaksa pengguna memahami seluruh fitur aplikasi pada layar pertama.

### 1.3 Satu Fokus per Area
- Terapkan batas **maksimal 1 Primary CTA** (tombol isi/solid dengan warna aksen)
  per viewport atau per section.
- Aksi pendamping wajib memakai gaya visual lebih rendah (secondary/outline atau
  ghost/text button).
- Hapus tombol dekoratif atau tautan berulang yang tidak menggerakkan pengguna
  menuju tujuan utama layar tersebut.

### 1.4 Bahasa Sederhana & Ramah Pemula
- Gunakan kata kerja aktif sehari-hari pada tombol dan navigasi: `"Simpan perubahan"`,
  `"Tambah materi"`, `"Mulai latihan"` — bukan label abstrak atau jargon internal.
- Tulis pesan error dan konfirmasi dalam 1–2 kalimat singkat yang menjelaskan
  **apa yang terjadi** dan **apa yang bisa dilakukan pengguna**.
- Hindari istilah teknis (mis. `"Payload invalid"`, `"Hydration"`, `"Re-index"`)
  pada teks yang dibaca pengguna umum.

---

## 2. Larangan Keras (Anti-AI Slop Checklist)

Tolak dan ganti pola berikut setiap kali muncul saat merancang atau mengedit UI:

- **NO Gradasi Neon & Glow Dekoratif:** Dilarang memakai gradasi ungu-biru-pink
  klise, neon glow, atau drop shadow berwarna menyala sebagai hiasan default
  pada kartu, tombol, atau teks judul.
- **NO Glassmorphism Massal:** Dilarang menumpuk `backdrop-blur` transparan di
  semua kartu, sidebar, dan panel. Pakai hanya bila memang ada lapisan mengambang
  (mis. modal backdrop atau sticky header tipis).
- **NO Card Soup (Kartu Berlapis-lapis):** Dilarang membungkus kartu di dalam
  kartu di dalam kartu dengan border tebal. Bangun struktur menggunakan
  **whitespace**, perbedaan tonal background tipis, atau garis pemisah `1px`.
- **NO Ornamen Kosong:** Dilarang memasang badge pill dekoratif di atas setiap
  judul, grid 3 kolom berisi lingkaran ikon generik tanpa nilai guna, atau kartu
  statistik palsu/tidak actionable.
- **NO Emoji sebagai Ikon UI:** Dilarang menggunakan emoji acak sebagai ikon
  navbar, sidebar, tombol aksi, atau heading bagian.
- **NO Panel Penuh Kontrol:** Dilarang menumpuk semua pengaturan, filter, dan
  tombol aksi dalam satu bar atau panel padat yang membuat pengguna bingung memilih.
- **NO Kontras Lemah & Teks Asal Jadi:** Dilarang memakai teks abu-abu tipis di
  atas permukaan abu-abu atau placeholder generik (`"Lorem ipsum"`, `"Item 1"`,
  `"Ketik sesuatu..."`) tanpa contoh konteks yang membantu.

---

## 3. Standar Visual & Sistem Token

### 3.1 Warna & Tema (Light & Dark)
- Gunakan sistem **palet netral berlapis** berbasis CSS custom properties/token:
  - `--bg-canvas` (latar halaman utama)
  - `--bg-surface` (panel/kartu primer)
  - `--bg-elevated` (input, dropdown, elemen terangkat)
  - `--border-subtle` (garis pemisah `1px` beropasitas rendah)
  - `--text-primary`, `--text-secondary`, `--text-muted`
- Batasi hanya **1 warna aksen utama** yang tenang (`--accent`) ditambah warna
  semantik seperlunya (`--status-success`, `--status-warning`, `--status-danger`).
- **Aturan Dark Mode:** Gunakan permukaan gelap kalem ala charcoal/Nordic
  (contoh: canvas `#0F1419` / `#11161C`, surface `#161D24`, aksen tenang seperti
  Obsidian Sage `#4D8B7A` atau slate blue `#3B82F6`), **bukan** hitam murni
  `#000000` dengan aksen neon menyilaukan.
- **Kontras Wajib (WCAG AA):** Minimal **`4.5:1`** untuk teks normal dan
  **`3:1`** untuk teks besar (≥18px bold / ≥24px) serta batas kontrol input/ikon aktif.

### 3.2 Tipografi
- Pakai maksimal **1–2 keluarga font**: 1 sans-serif mudah dibaca untuk UI/body
  dan opsional 1 monospace untuk kode, shortcut, atau angka teknis.
- Tetapkan skala ukuran & bobot konsisten:
  - `heading`: `24px–32px`, bobot `600–700`, `line-height: 1.2–1.3`, `text-wrap: balance`
  - `subhead`: `16px–20px`, bobot `600`, `line-height: 1.35`
  - `body`: `14px–16px` (min `16px` untuk teks baca utama/mobile), bobot `400`, `line-height: 1.5–1.65`
  - `caption`: `12px–13px`, bobot `500`, tetap memenuhi kontras `>= 4.5:1`
- Batasi lebar paragraf bacaan pada **`60ch–72ch`**.
- Terapkan `font-variant-numeric: tabular-nums` (`tabular-nums`) pada angka
  dinamis, tabel data, harga, skor, dan timer agar lebar angka tidak bergeser.

### 3.3 Spasi, Grid & Radius Sudut
- Semua jarak (padding, gap, margin) wajib mengikuti kelipatan **`4px` / `8px`**
  (`4, 8, 12, 16, 20, 24, 32, 40, 48px`).
- Beri ruang bernapas konsisten: minimal `16px–24px` padding dalam panel dan
  `16px–24px` jarak antar kelompok konten; hindari elemen berdesakan.
- Jaga keselarasan garis kiri/kanan (alignment) di seluruh kolom grid.
- Konsistenkan radius sudut dalam satu keluarga:
  - Panel / kartu / modal: **`8px–12px`**
  - Tombol / input / tab: **`6px–8px`**
  - Jangan mencampur sudut kotak tajam, `12px`, dan pil `9999px` secara acak
    pada jenis elemen yang sama.

### 3.4 Ikonografi & Motion
- Gunakan **1 set ikon vektor konsisten** (mis. Lucide) dengan `stroke-width`
  seragam (`1.75–2`) dan ukuran proporsional (`16px` di tombol/input, `18px–20px`
  di navigasi).
- Pasangkan label teks di sebelah ikon untuk aksi yang tidak langsung obvious;
  ikon dekoratif diberi `aria-hidden="true"`, tombol ikon-saja wajib diberi `aria-label`.
- **Motion Fungsional Saja:** Gunakan transisi cepat **`150ms–220ms`**, kurva
  `ease-out`, hanya pada properti `opacity` dan `transform`. Hindari efek
  bounce, paralaks berlebihan, atau animasi lambat yang menunda interaksi.
- Wajib menghormati `@media (prefers-reduced-motion: reduce)`.

---

## 4. State Lengkap, Responsivitas & Aksesibilitas

### 4.1 Delapan State Wajib Setiap Komponen Interaktif
1. **Default:** Hirarki jelas, dapat dikenali sebagai elemen interaktif (`cursor: pointer`).
2. **Hover:** Perubahan background atau border halus tanpa menggeser layout.
3. **Active / Pressed:** Umpan balik instan saat ditekan.
4. **Focus-Visible:** Ring fokus keyboard tegas minimal `2px` dengan `outline-offset: 2px`
   (dilarang menghapus outline tanpa pengganti yang terlihat jelas).
5. **Disabled:** Opasitas turun (`0.45–0.55`), `cursor: not-allowed`, atribut `disabled` asli.
6. **Loading:** Utamakan **skeleton halus** dengan tinggi tetap (cegah layout shift)
   dan tombol `disabled` + label progres; hindari spinner menutupi seluruh layar.
7. **Empty State:** 1–2 kalimat jelas mengapa kosong + **1 Primary CTA** untuk mulai.
8. **Error State:** Tampil dekat sumber masalah dengan ikon semantik, bahasa ramah,
   dan tombol/langkah perbaikan konkret (`"Coba lagi"` atau petunjuk koreksi input).

### 4.2 Mobile-First & Alur Ringkas
- Rancang mulai dari layar kecil (`375px`), lalu skala ke tablet (`768px`) dan
  desktop (`1024px–1440px`) dengan **nol horizontal overflow**.
- Target sentuh tombol, link, tab, dan kontrol interaktif minimal **`44×44px`**
  pada perangkat sentuh dengan jarak antar target minimal `8px` dan `touch-action: manipulation`.
- Pangkas langkah pada alur kritis (login, signup, tambah data cepat): hanya
  minta field yang benar-benar diperlukan, sediakan nilai default cerdas, dan
  tampilkan validasi tepat di bawah field terkait.

---

## 5. Alur Kerja Wajib Saat Skill Aktif

Jalankan 4 langkah ini secara berurutan sebelum mengirim hasil ke pengguna:

1. **Audit & Pangkas:** Daftar semua elemen di layar/komponen target. Hapus
   elemen dekoratif tanpa fungsi, gabungkan kontrol duplikat, dan pindahkan
   opsi lanjutan ke tab/popover/drawer.
2. **Tetapkan Hierarki:** Tulis singkat 1 tujuan utama layar, 1 Primary CTA,
   dan urutan prioritas baca (atas -> bawah, penting -> pendukung).
3. **Implementasikan Bersih:** Gunakan token warna semantik, skala tipografi,
   kelipatan spasi `4px`/`8px`, 1 set ikon vektor konsisten, responsivitas
   mobile-first, dan lengkapi seluruh 8 state UI.
4. **Self-Audit Anti-AI Slop:** Verifikasi hasil dengan checklist ini; bila ada
   pelanggaran, perbaiki dulu sebelum selesai:
   - [ ] Lulus 3-Second Clarity Test (lokasi, fokus, dan CTA langsung terbaca).
   - [ ] Maksimal 1 Primary CTA per area/viewport.
   - [ ] Tidak ada gradasi neon, glassmorphism massal, card soup, atau emoji ikon.
   - [ ] Kontras warna WCAG AA (`>= 4.5:1`) dan `:focus-visible` jelas.
   - [ ] Spasi kelipatan `4px`/`8px`, radius konsisten, `tabular-nums` pada angka.
   - [ ] Empty, loading (skeleton), error, dan viewport mobile `375px` tertangani.

---

## 6. Referensi Cepat: AI Slop vs. Desain Bersih

| Aspek | AI Slop (Ditolak) | Desain Bersih (Diharapkan) |
| --- | --- | --- |
| **Struktur Layout** | Kartu di dalam kartu di dalam kartu dengan border tebal & shadow berat | Whitespace terukur (`16–24px`), lapisan tonal background halus, dan divider `1px` |
| **Warna & Dark Mode** | Hitam pekat `#000` + gradasi ungu-pink neon + glow warna-warni | Charcoal/Nordic tenang (`#0F1419` / `#161D24`) + 1 aksen kalem (mis. sage/slate) kontras `>= 4.5:1` |
| **Hierarki Aksi** | 4 tombol warna solid bersaing di header atau 1 kartu | 1 Primary CTA solid; aksi lain memakai outline/ghost atau dipindah ke menu `⋯` |
| **Heading & Section** | Badge pill dekoratif di atas setiap judul + 3 kotak ikon lingkaran generik | Judul lugas + 1 kalimat konteks fungsional; tampilkan komponen yang langsung bisa dipakai |
| **Ikon & Navigasi** | Emoji campur-aduk (`🚀`, `🔥`, `✨`) sebagai ikon menu/tombol | 1 set ikon vektor seragam (Lucide `16–20px`) + label teks jelas |
| **Kontrol & Filter** | 12 dropdown & toggle dijejalkan di satu bar penuh | 1–2 filter utama tampil langsung; opsi lanjutan di popover/drawer `"Filter lanjutan"` |
| **Loading & Kosong** | Spinner penuh layar atau halaman blank tanpa arahan | Skeleton halus berdimensi tetap saat memuat; empty state 1 kalimat + 1 tombol mulai |
| **Form & Error** | Placeholder tanpa label + pesan `"Error 422: Invalid payload"` di atas | Label eksplisit + helper singkat + pesan ramah di bawah field (`"Email belum lengkap, tambahkan @"`) |
