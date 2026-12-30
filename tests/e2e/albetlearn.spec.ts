import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";

async function enterWorkspaceIfLanding(page: Page) {
  const startBtn = page
    .getByRole("button", { name: /^Mulai Belajar Gratis$/i })
    .first();
  try {
    await startBtn.waitFor({ state: "visible", timeout: 2500 });
    await startBtn.click();
  } catch {
    // Already inside workspace
  }
}

async function dismissOnboardingIfVisible(page: Page) {
  await enterWorkspaceIfLanding(page);
  const onboardingDialog = page.getByRole("dialog", {
    name: /Onboarding Cepat AlbetLearn\.ai/i,
  });
  try {
    await onboardingDialog.waitFor({ state: "visible", timeout: 2500 });
    await onboardingDialog.getByRole("button", { name: /^Lewati$/i }).click();
    await expect(onboardingDialog).toBeHidden();
  } catch {
    // Already dismissed
  }
}

test.describe("AlbetLearn.ai v2.0 End-to-End Suite", () => {
  test("Alur lengkap Mode Tamu: Focus Home, Demo Instan, Persist Preset & Tema, Active Recall (Salah+Yakin), Kuis Diagnosis, Analitik & Export JSON", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    // 1. Focus Home tampil di Mode Tamu tanpa error
    await page.goto("/");
    await dismissOnboardingIfVisible(page);
    await expect(
      page.getByText(/Focus Home · AlbetLearn\.ai/i)
    ).toBeVisible();

    const nav = page.getByRole("navigation", { name: "Navigasi Utama" });
    await nav.getByRole("button", { name: /Upload Hub/i }).click();
    await expect(
      page.getByRole("heading", { name: /Upload Hub & Ingesti AI/i })
    ).toBeVisible();

    // Muat Modul Demo Instan
    await page
      .getByRole("button", { name: /Muat Modul Demo Instan/i })
      .first()
      .click();

    await expect(
      page
        .getByRole("main")
        .getByText(/^Neuroplastisitas & Ilmu Memori Adaptif$/i)
        .first()
    ).toBeVisible({ timeout: 10_000 });
    await expect(
      page.getByRole("button", { name: /Tes Diagnostik Cepat/i })
    ).toBeVisible();

    // Buka modul ke Knowledge Graph
    await page.getByRole("button", { name: /^Buka Modul$/i }).click();
    await expect(
      page.getByRole("heading", { name: /Knowledge Graph & FIRe/i })
    ).toBeVisible();

    // 2. Ubah Preset & Tema di Settings Studio lalu verifikasi bertahan pasca reload
    await page.getByRole("button", { name: /Buka Settings Studio/i }).click();
    const dialog = page.getByRole("dialog", { name: "Settings Studio" });
    await expect(dialog).toBeVisible();

    await dialog.getByRole("button", { name: /Kebut Ujian \(H-1\)/i }).click();
    await dialog.getByRole("tab", { name: /Tampilan/i }).click();
    await dialog.getByRole("button", { name: /^AMOLED$/i }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "amoled");

    await dialog.getByRole("button", { name: /Tutup Settings Studio/i }).click();
    await page.reload();

    // Verifikasi persistensi tema & preset
    await expect(page.locator("html")).toHaveAttribute("data-theme", "amoled");
    await expect(page.getByText(/Kebut Ujian \(H-1\)/i).first()).toBeVisible();
    await expect(
      nav.getByRole("button", { name: /Knowledge Graph/i })
    ).toHaveCount(0);

    // 3. Selesaikan 2 kartu Active Recall (termasuk skenario Salah + Yakin)
    await nav.getByRole("button", { name: /Active Recall FSRS/i }).click();
    await expect(
      page.getByRole("heading", { name: /Active Recall FSRS/i })
    ).toBeVisible();

    const revealBtn = page.getByRole("button", {
      name: /Buka Jawaban|Pilih Tebak/i,
    });
    await expect(revealBtn).toBeDisabled();

    await page.getByRole("button", { name: /^Yakin/i }).click();
    await expect(revealBtn).toBeEnabled();
    await revealBtn.click();

    await page.getByRole("button", { name: /^Salah/i }).click();
    await expect(
      page.getByText(/Miskonsepsi Aktif \(Salah \+ Yakin\)/i)
    ).toBeVisible();
    await expect(page.getByText(/1 miskonsepsi/i)).toBeVisible();

    await page.getByRole("button", { name: /^Ragu/i }).click();
    await page.getByRole("button", { name: /Buka Jawaban/i }).click();
    await page.getByRole("button", { name: /^Benar/i }).click();
    await expect(page.getByText(/Selesai:\s*2/i)).toBeVisible();

    // 4. Selesaikan 1 sesi Kuis (melalui Panel Pengaturan Kuis Cepat) & cek grafik diagnosis
    await nav.getByRole("button", { name: /Interleaved Quiz/i }).click();
    await expect(
      page.getByRole("heading", { name: /Interleaved Quiz/i })
    ).toBeVisible();

    // Pilih preset cepat Pemanasan Cepat (5 soal)
    await page.getByTestId("quiz-preset-warmup").click();

    const diagnosisHeading = page.getByRole("heading", {
      name: /Grafik Kelemahan per Node Konsep/i,
    });

    for (let step = 0; step < 8; step++) {
      if (await diagnosisHeading.isVisible()) break;

      const essayBox = page.locator("textarea");
      const isEssay = await essayBox.isVisible();
      if (isEssay) {
        await essayBox.fill(
          "Interleaving dan kalibrasi keyakinan membantu membedakan konsep dan mendeteksi miskonsepsi secara objektif."
        );
        await page
          .getByRole("button", { name: /Bandingkan dengan Kunci Rubrik/i })
          .click();
        await page
          .getByRole("button", { name: /Jawaban Saya Tepat/i })
          .click();
      } else {
        const firstOption = page
          .locator("button")
          .filter({ has: page.locator("span", { hasText: /^A$/ }) })
          .first();
        await firstOption.click();
        await page
          .getByRole("button", {
            name: /Periksa Jawaban|Simpan & Soal Berikutnya/i,
          })
          .click();
      }

      const nextBtn = page.getByRole("button", {
        name: /Soal Berikutnya|Lihat Hasil Diagnosis/i,
      });
      await expect(nextBtn).toBeVisible({ timeout: 10_000 });
      await nextBtn.click();
    }

    await expect(diagnosisHeading).toBeVisible({ timeout: 10_000 });
    await expect(
      page.getByRole("button", { name: /Generate Soal Baru \(AI\)/i })
    ).toBeVisible();

    // 5. Cek Dashboard Analitik & Focus Home ("Mulai Sesi Hari Ini")
    await nav.getByRole("button", { name: /^Analitik$/i }).click();
    await expect(
      page.getByRole("heading", { name: /Dashboard Analitik Belajar/i })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /Jalur Ekspedisi 30 Hari/i })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /Topik Rawan Lupa/i })
    ).toBeVisible();

    await nav.getByRole("button", { name: /Focus Home/i }).click();
    await page.getByRole("button", { name: /Mulai Sesi Hari Ini/i }).click();
    await expect(page.getByText(/Sesi Hari Ini \(Semua Modul\)/i)).toBeVisible();

    // 6. Export Backup JSON tanpa console error
    await page.getByRole("button", { name: /Buka Settings Studio/i }).click();
    const settingsDialog = page.getByRole("dialog", {
      name: "Settings Studio",
    });
    await settingsDialog.getByRole("tab", { name: /Tampilan/i }).click();

    const downloadPromise = page.waitForEvent("download");
    await settingsDialog
      .getByRole("button", { name: /Export Backup/i })
      .click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toMatch(
      /^albetlearn-backup-\d{4}-\d{2}-\d{2}\.json$/
    );

    const downloadPath = await download.path();
    expect(downloadPath).toBeTruthy();
    if (downloadPath) {
      const rawJson = fs.readFileSync(downloadPath, "utf-8");
      const parsed = JSON.parse(rawJson) as {
        app: string;
        data: {
          modules: unknown[];
          nodes: unknown[];
          flashcards: unknown[];
          quizzes: unknown[];
          studyLogs: unknown[];
        };
      };
      expect(parsed.app).toBe("AlbetLearn.ai");
      expect(parsed.data.modules.length).toBeGreaterThanOrEqual(1);
      expect(parsed.data.nodes.length).toBeGreaterThanOrEqual(1);
      expect(parsed.data.flashcards.length).toBeGreaterThanOrEqual(1);
      expect(parsed.data.quizzes.length).toBeGreaterThanOrEqual(1);
      expect(parsed.data.studyLogs.length).toBeGreaterThanOrEqual(2);
    }

    expect(pageErrors, `Page errors: ${pageErrors.join("; ")}`).toEqual([]);
    expect(
      consoleErrors,
      `Console errors: ${consoleErrors.join("; ")}`
    ).toEqual([]);
  });

  test("Zero-Config AI Paste Ingestion (Offline Smart Engine), Tes Diagnostik Cepat, & AuthModal Mode Tamu tanpa console error", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    await page.goto("/");
    await dismissOnboardingIfVisible(page);

    // Cek AuthModal lewat dropdown Profil/Status (Google OAuth + Email/Password + Lanjut sebagai Tamu)
    await page
      .getByRole("button", { name: /Profil, status AI, dan Mode Tamu/i })
      .click();
    await page
      .getByRole("button", { name: /Masuk \/ Daftar Akun/i })
      .click();
    const authDialog = page.getByRole("dialog", {
      name: /Masuk ke AlbetLearn\.ai/i,
    });
    await expect(authDialog).toBeVisible();
    await expect(
      authDialog.getByRole("button", { name: /Lanjutkan dengan Google/i })
    ).toBeVisible();
    await authDialog
      .getByRole("button", { name: /Lanjut sebagai Tamu \(Offline\)/i })
      .click();
    await expect(authDialog).toBeHidden();

    // Uji Zero-Config Ingest Paste Teks dengan profil STEM (harus sukses tanpa API key!)
    const nav = page.getByRole("navigation", { name: "Navigasi Utama" });
    await nav.getByRole("button", { name: /Upload Hub/i }).click();

    await page.getByTestId("upload-advanced-toggle").click();
    await page.getByRole("button", { name: /^STEM$/i }).click();
    await page.getByRole("tab", { name: /Paste Teks/i }).click();
    await page
      .locator("textarea")
      .fill(
        "Hukum Kedua Newton menyatakan bahwa percepatan benda sebanding dengan gaya total yang bekerja dan berbanding terbalik dengan massanya (F = m * a). Energi kinetik suatu benda bermassa m yang bergerak dengan kecepatan v adalah 1/2 m v^2. Momentum linier p = m * v bersifat kekal pada sistem tertutup tanpa gaya eksternal. Usaha adalah hasil kali gaya dengan perpindahan searah gaya."
      );

    await page.getByRole("button", { name: /Ekstrak Teks dengan AI/i }).click();

    // Tunggu selesai & klik Tes Diagnostik Cepat
    const diagBtn = page.getByRole("button", {
      name: /Tes Diagnostik Cepat/i,
    });
    await expect(diagBtn).toBeVisible({ timeout: 20_000 });
    await diagBtn.click();

    await expect(page.getByText(/Tes Diagnostik Cepat \(1\//i)).toBeVisible();

    // Lewati atau selesaikan cepat
    await page.getByRole("button", { name: /^Lewati$/i }).click();
    await expect(
      page.getByRole("heading", { name: /Knowledge Graph & FIRe/i })
    ).toBeVisible();

    expect(pageErrors, `Page errors: ${pageErrors.join("; ")}`).toEqual([]);
    expect(
      consoleErrors,
      `Console errors: ${consoleErrors.join("; ")}`
    ).toEqual([]);
  });

  test("Milestone 9: Kontrol Jumlah Soal, Pilihan Kesulitan, & Generate Soal Baru (AI) tanpa console error", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    await page.goto("/");
    await dismissOnboardingIfVisible(page);

    // Muat Modul Demo Instan dari Upload Hub
    const nav = page.getByRole("navigation", { name: "Navigasi Utama" });
    await nav.getByRole("button", { name: /Upload Hub/i }).click();
    await page
      .getByRole("button", { name: /Muat Modul Demo Instan/i })
      .first()
      .click();
    await expect(
      page.getByRole("button", { name: /^Buka Modul$/i })
    ).toBeVisible({ timeout: 10_000 });

    // Buka Mode Interleaved Quiz & buka panel Atur Manual
    await nav.getByRole("button", { name: /Interleaved Quiz/i }).click();
    await page.getByTestId("quiz-manual-toggle").click();
    await expect(
      page.getByText(/Pengaturan Kuis Cepat/i)
    ).toBeVisible();

    // Verifikasi tombol cepat jumlah soal (5, 10, 15, 20) & input angka 3-30
    await page.getByRole("button", { name: /^15$/ }).click();
    const countInput = page.getByRole("spinbutton", {
      name: /Jumlah Soal Kuis/i,
    });
    await expect(countInput).toHaveValue("15");

    // Set angka kustom 6, pilih tingkat kesulitan Sulit (HOTS), dan Topik Lemah Saja
    await countInput.fill("6");
    await page.getByRole("button", { name: /Sulit \(HOTS\)/i }).click();
    await page.getByRole("button", { name: /Topik Lemah Saja/i }).click();

    // Klik Generate Soal Baru (AI)
    await page
      .getByRole("button", { name: /Generate Soal Baru \(AI\)/i })
      .click();

    // Verifikasi sesi baru langsung aktif dengan 6 soal, badge kesulitan Sulit, & pesan sukses ramah
    await expect(page.getByText(/^1\/6$/)).toBeVisible({ timeout: 20_000 });
    await expect(
      page.getByText(/6 soal baru dibuat menggunakan/i)
    ).toBeVisible();
    await expect(page.getByText(/^Sulit$/).first()).toBeVisible();

    // Pastikan persistensi pengaturan kuis tetap terjaga setelah reload
    await page.reload();
    await page.getByRole("button", { name: /Buka Settings Studio/i }).click();
    const dialog = page.getByRole("dialog", { name: "Settings Studio" });
    await dialog.getByRole("tab", { name: /Sesi|Kuis, Feynman/i }).click();
    await expect(dialog.getByText(/6 soal/i)).toBeVisible();

    expect(pageErrors, `Page errors: ${pageErrors.join("; ")}`).toEqual([]);
    expect(
      consoleErrors,
      `Console errors: ${consoleErrors.join("; ")}`
    ).toEqual([]);
  });

  test("Milestone 10: Onboarding Skip, Catatan Pribadi, Edit Kartu, Shortcut Keyboard, & Jelaskan Lebih Sederhana tanpa console error", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    // 1. Masuk ke workspace dari Landing -> Onboarding Cepat muncul pada kunjungan pertama & bisa dilewati
    await page.goto("/");
    await enterWorkspaceIfLanding(page);
    const onboarding = page.getByRole("dialog", {
      name: /Onboarding Cepat AlbetLearn\.ai/i,
    });
    await expect(onboarding).toBeVisible({ timeout: 10_000 });
    await onboarding.getByRole("button", { name: /^Lewati$/i }).click();
    await expect(onboarding).toBeHidden();

    // Muat Modul Demo Instan lalu buka Knowledge Graph
    const nav = page.getByRole("navigation", { name: "Navigasi Utama" });
    await nav.getByRole("button", { name: /Upload Hub/i }).click();
    await page
      .getByRole("button", { name: /Muat Modul Demo Instan/i })
      .first()
      .click();
    await expect(
      page.getByRole("button", { name: /^Buka Modul$/i })
    ).toBeVisible({ timeout: 10_000 });
    await page.getByRole("button", { name: /^Buka Modul$/i }).click();

    // Verifikasi Dropdown Switcher Modul di Header
    const moduleSwitcher = page.getByRole("combobox", {
      name: /Pilih Modul Aktif/i,
    });
    await expect(moduleSwitcher).toBeVisible();

    // 2. Klik salah satu node di Knowledge Graph -> Catatan Pribadi + Jelaskan Lebih Sederhana
    await page.locator(".react-flow__node").first().click();
    const notesBox = page.getByRole("textbox", { name: /Catatan Pribadi/i });
    await expect(notesBox).toBeVisible({ timeout: 10_000 });
    await notesBox.fill("Pengingat ujian: ulangi konsep ini setiap malam.");
    await notesBox.blur();
    await expect(page.getByText(/Tersimpan otomatis/i)).toBeVisible({
      timeout: 5_000,
    });

    // Klik tombol "Bingung? Jelaskan Lebih Sederhana" di drawer node
    await page
      .getByRole("button", { name: /Bingung\? Jelaskan Lebih Sederhana/i })
      .click();
    await expect(
      page.getByTestId("contextual-explain-result")
    ).toBeVisible({ timeout: 15_000 });

    // Tutup drawer node
    await page.getByRole("button", { name: /Tutup panel konsep/i }).click();

    // 3. Pindah ke Active Recall -> Edit Kartu + Keyboard Shortcut + Jelaskan Lebih Sederhana
    await nav.getByRole("button", { name: /Active Recall FSRS/i }).click();
    await page.getByRole("button", { name: /^Edit Kartu$/i }).click();

    const editDialog = page.getByRole("dialog", {
      name: /Edit Kartu Flashcard/i,
    });
    await expect(editDialog).toBeVisible();
    const frontEdit = editDialog.getByRole("textbox", {
      name: /Edit Sisi Depan Kartu/i,
    });
    await frontEdit.fill("Kartu hasil edit: Apa inti {{Neuroplastisitas}}?");
    await editDialog.getByRole("button", { name: /Simpan Perubahan/i }).click();
    await expect(editDialog).toBeHidden();
    await expect(page.getByText(/Kartu hasil edit:/i)).toBeVisible();

    // Gunakan keyboard shortcut: '3' (Yakin) -> Space (buka jawaban)
    await page.keyboard.press("3");
    await page.keyboard.press("Space");
    await expect(
      page.getByRole("button", { name: /Bingung\? Jelaskan Lebih Sederhana/i })
    ).toBeVisible();

    // Reload untuk memastikan flag onboarding tetap tersimpan (tidak muncul lagi)
    await page.reload();
    await expect(
      page.getByRole("dialog", { name: /Onboarding Cepat AlbetLearn\.ai/i })
    ).toHaveCount(0);

    expect(pageErrors, `Page errors: ${pageErrors.join("; ")}`).toEqual([]);
    expect(
      consoleErrors,
      `Console errors: ${consoleErrors.join("; ")}`
    ).toEqual([]);
  });

  test("Deep Navy Design System & Bento Grid #fitur interaktif (desktop & mobile) tanpa console error", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    // 1. Buka /#fitur & verifikasi tema default Deep Navy (#060d1f)
    await page.goto("/#fitur");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    const bgColor = await page.evaluate(
      () => getComputedStyle(document.body).backgroundColor
    );
    expect(bgColor).toBe("rgb(6, 13, 31)");

    await expect(
      page.getByRole("heading", {
        name: /Semua Mode Belajar dalam Satu Sistem Terpadu/i,
      })
    ).toBeVisible();

    // 2. Uji 4 Kartu Bento Interaktif (01–04) + Strip Mode Tambahan
    await expect(page.getByText(/184 hal/i)).toBeVisible();
    await expect(page.getByText(/6 poin inti/i)).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /Ringkasan & Catatan Otomatis/i })
    ).toBeVisible();

    // Kartu 02: Tutor AI 24/7 klik prompt cepat
    await page.getByRole("button", { name: /^Analogi singkat$/i }).click();
    await expect(
      page.getByText(/pengingat menyiram tanaman tepat sebelum layu/i)
    ).toBeVisible();

    // Kartu 03: Smart Flashcards FSRS klik untuk balik
    const flipCardBtn = page.getByRole("button", { name: /Klik balik/i });
    await flipCardBtn.click();
    await expect(flipCardBtn).toContainText(/Long-Term Potentiation \(LTP\)/i);

    // Kartu 04: Kuis Interaktif Adaptif klik jawaban benar -> indikator +10 XP muncul
    await page
      .getByRole("button", {
        name: /Active Recall \+ jadwal FSRS tepat sebelum lupa/i,
      })
      .click();
    await expect(page.getByText(/\+10 XP/i).first()).toBeVisible();

    // Strip tambahan mode unggulan lain
    await expect(page.getByText(/^Peta Konsep$/i)).toBeVisible();
    await expect(page.getByText(/^Podcast AI$/i)).toBeVisible();
    await expect(page.getByText(/^Blurting$/i)).toBeVisible();
    await expect(page.getByText(/^Mode H-1$/i)).toBeVisible();

    // 3. Uji toggle Light Navy (#f4f8ff) lalu kembali ke Deep Navy (#060d1f)
    const themeToggle = page.getByRole("button", {
      name: /Ganti tema Deep Navy atau Light Navy/i,
    });
    await themeToggle.click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    const lightBg = await page.evaluate(
      () => getComputedStyle(document.body).backgroundColor
    );
    expect(lightBg).toBe("rgb(244, 248, 255)");

    await themeToggle.click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

    // 4. Jalur masuk 1-klik "Mulai Belajar Gratis" ke Workspace utama
    await page
      .getByRole("button", { name: /^Mulai Belajar Gratis$/i })
      .first()
      .click();
    await dismissOnboardingIfVisible(page);
    await expect(
      page.getByText(/Focus Home · AlbetLearn\.ai/i)
    ).toBeVisible();

    expect(pageErrors, `Page errors: ${pageErrors.join("; ")}`).toEqual([]);
    expect(
      consoleErrors,
      `Console errors: ${consoleErrors.join("; ")}`
    ).toEqual([]);
  });

  test("Milestone 12: Workspace Catatan, Sumber, Tempel, Split-Screen Tutor AI, Breadcrumb & Gamifikasi XP", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    await page.goto("/");
    await dismissOnboardingIfVisible(page);

    // Verifikasi badge gamifikasi (Streak, Level, XP) di header
    await expect(page.getByTestId("gamification-badges")).toBeVisible();

    // Muat Modul Demo Instan
    const nav = page.getByRole("navigation", { name: "Navigasi Utama" });
    await nav.getByRole("button", { name: /Upload Hub/i }).click();
    await page
      .getByRole("button", { name: /Muat Modul Demo Instan/i })
      .first()
      .click();
    await expect(
      page.getByRole("button", { name: /^Buka Modul$/i })
    ).toBeVisible({ timeout: 10_000 });
    await page.getByRole("button", { name: /^Buka Modul$/i }).click();

    // 1. Buka tab Catatan -> verifikasi Breadcrumb, Split-Screen Tutor AI default terbuka, toolbar & +20 XP
    await nav.getByRole("button", { name: /^Catatan$/i }).click();
    await expect(
      page.getByRole("navigation", { name: "Breadcrumb Workspace" })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Ekspor PDF/i })
    ).toBeVisible();
    await page.getByRole("tab", { name: /^Split$/i }).click();
    await expect(
      page.getByRole("toolbar", { name: /Toolbar Format Catatan/i })
    ).toBeVisible();

    // Split-Screen Tutor AI terbuka otomatis di desktop lebar (1440px)
    const tutorSidebar = page.getByTestId("tutor-chat-sidebar");
    await expect(tutorSidebar).toBeVisible({ timeout: 5_000 });
    await tutorSidebar
      .getByRole("button", { name: /Buat ringkasan 5 baris/i })
      .click();
    await expect(
      tutorSidebar.getByText(/Ringkasan 5 Baris|Memori Kerja/i).first()
    ).toBeVisible({ timeout: 15_000 });

    // Klaim +20 XP menyelesaikan catatan
    await page
      .getByRole("button", { name: /Selesai(?: Catatan)? \(\+20 XP\)/i })
      .click();
    await expect(page.getByTestId("xp-toast")).toBeVisible();
    await expect(page.getByTestId("gamification-badges")).toContainText(
      /20 XP/i
    );

    // 2. Buka grup Studio lalu tab Sumber -> cari kata kunci & verifikasi highlight
    await nav.getByRole("button", { name: /Toggle grup Studio/i }).click();
    await nav.getByRole("button", { name: /^Sumber$/i }).click();
    const searchInput = page.getByRole("searchbox", {
      name: /Cari kata kunci di dokumen sumber/i,
    });
    await expect(searchInput).toBeVisible();
    await searchInput.fill("LTP");
    await expect(page.getByTestId("source-match-count")).toContainText(
      /[1-9]\d*\s+cocok/i
    );

    // 3. Buka tab Tempel (Quick Capture) -> simpan tempelan, ubah jadi Flashcard, Soal & Jelaskan AI
    await nav.getByRole("button", { name: /^Tempel$/i }).click();
    const captureBox = page.getByRole("textbox", {
      name: /Tempel potongan teks atau rumus cepat/i,
    });
    await captureBox.fill(
      "Desirable Difficulty: Kesulitan produktif saat {{Active Recall}} memperkuat jejak memori."
    );
    await page.getByRole("button", { name: /Simpan Tempelan/i }).click();
    await expect(page.getByText(/Tempelan Tersimpan \(1\)/i)).toBeVisible();

    await page
      .getByRole("button", { name: /Ubah jadi Flashcard/i })
      .last()
      .click();
    await expect(
      page.getByText(/Berhasil diubah menjadi 1 kartu Flashcard/i)
    ).toBeVisible();

    await page
      .getByRole("button", { name: /Ubah jadi Soal/i })
      .last()
      .click();
    await expect(
      page.getByText(/Berhasil diubah menjadi 1 soal latihan/i)
    ).toBeVisible();

    expect(pageErrors, `Page errors: ${pageErrors.join("; ")}`).toEqual([]);
    expect(
      consoleErrors,
      `Console errors: ${consoleErrors.join("; ")}`
    ).toEqual([]);
  });

  test("Milestone 13: Tab Podcast (2 Peran), Mode Blurting (+15 XP & Flashcard), Cornell Notes + Mermaid, & Esai Rubrik AI", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    await page.goto("/");
    await dismissOnboardingIfVisible(page);

    // Muat Modul Demo Instan
    const nav = page.getByRole("navigation", { name: "Navigasi Utama" });
    await nav.getByRole("button", { name: /Upload Hub/i }).click();
    await page
      .getByRole("button", { name: /Muat Modul Demo Instan/i })
      .first()
      .click();
    await expect(
      page.getByRole("button", { name: /^Buka Modul$/i })
    ).toBeVisible({ timeout: 10_000 });
    await page.getByRole("button", { name: /^Buka Modul$/i }).click();

    // 1. Buka grup Studio lalu Tab Podcast: generate skrip 2 peran (Host & Mentor), ubah kecepatan & simpan ke AlbetLearnDB
    await nav.getByRole("button", { name: /Toggle grup Studio/i }).click();
    await nav.getByRole("button", { name: /^Podcast$/i }).click();
    await page
      .getByRole("button", { name: /Buat Skrip Podcast AI/i })
      .click();
    await expect(page.getByText(/^Host$/i).first()).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText(/^Mentor$/i).first()).toBeVisible();
    await page.getByRole("button", { name: /^1\.25×$/ }).click();
    await page.getByRole("button", { name: /Simpan Skrip/i }).click();
    await expect(
      page.getByText(/Skrip Podcast tersimpan di AlbetLearnDB/i)
    ).toBeVisible();

    // 2. Tab Blurting: pilih 5 menit, ketik ingatan, evaluasi 3 kelompok, +15 XP & tambah terlewat ke Flashcard
    await nav.getByRole("button", { name: /^Blurting$/i }).click();
    await page.getByRole("button", { name: /^5 mnt$/i }).click();
    await expect(page.getByTestId("blurting-timer")).toContainText("05:00");
    await page
      .getByRole("textbox", { name: /Ketikan ingatan Blurting/i })
      .fill(
        "Memori kerja kapasitasnya terbatas sekitar 4 unit dan diatasi dengan chunking agar masuk memori jangka panjang. Active recall jauh lebih baik daripada membaca ulang pasif."
      );
    await page
      .getByRole("button", { name: /Evaluasi Blurting \(\+15 XP\)/i })
      .click();

    const blurtResult = page.getByTestId("blurting-result");
    await expect(blurtResult).toBeVisible({ timeout: 20_000 });
    await expect(blurtResult.getByText(/Sudah Benar \(\d+\)/i)).toBeVisible();
    await expect(
      blurtResult.getByText(/Perlu Diperdalam \(\d+\)/i)
    ).toBeVisible();
    await expect(blurtResult.getByText(/Terlewat \(\d+\)/i)).toBeVisible();
    await expect(page.getByTestId("gamification-badges")).toContainText(
      /15 XP/i
    );

    const addMissedBtn = blurtResult.getByRole("button", {
      name: /Tambahkan yang Terlewat ke Flashcard/i,
    });
    if (await addMissedBtn.isVisible()) {
      await addMissedBtn.click();
      await expect(
        blurtResult.getByText(/Ditambahkan ke Flashcard/i)
      ).toBeVisible();
    }

    // 3. Tab Catatan: verifikasi Mermaid Diagram & Cornell Notes toggle Sembunyikan Isi
    await nav.getByRole("button", { name: /^Catatan$/i }).click();
    await expect(page.getByTestId("mermaid-diagram")).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole("tab", { name: /^Cornell$/i }).click();
    await expect(page.getByTestId("cornell-notes-view")).toBeVisible();
    await page.getByRole("button", { name: /Sembunyikan Isi/i }).click();
    await expect(
      page.getByText(/Isi disembunyikan untuk uji mandiri/i).first()
    ).toBeVisible();

    // 4. Mode Esai & Studi Kasus (Rubrik AI) di Interleaved Quiz (buka Atur Manual dulu)
    await nav.getByRole("button", { name: /Interleaved Quiz/i }).click();
    await page.getByTestId("quiz-manual-toggle").click();
    await page
      .getByRole("tab", { name: /Esai & Studi Kasus/i })
      .click();
    await page.getByRole("button", { name: /^2 Soal$/i }).click();
    await page
      .getByRole("button", {
        name: /Mulai Esai & Studi Kasus \(2 Soal · Rubrik AI\)/i,
      })
      .click();

    const essayBox = page.locator("textarea");
    await expect(essayBox).toBeVisible({ timeout: 15_000 });
    await essayBox.fill(
      "Interleaving mencampur beberapa tipe soal dalam satu sesi karena melatih otak mendiagnosis pola masalah terlebih dahulu, misalnya mencampur soal substitusi dan parsial saat latihan kalkulus."
    );
    await page
      .getByRole("button", { name: /Nilai dengan Rubrik AI \(0–100\)/i })
      .click();

    const scorecard = page.getByTestId("essay-rubric-scorecard");
    await expect(scorecard).toBeVisible({ timeout: 20_000 });
    await expect(scorecard.getByText(/Ketepatan Konsep/i).first()).toBeVisible();
    await expect(scorecard.getByText(/Kelengkapan Poin/i).first()).toBeVisible();
    await expect(
      scorecard.getByText(/Contoh \/ Penerapan/i).first()
    ).toBeVisible();

    expect(pageErrors, `Page errors: ${pageErrors.join("; ")}`).toEqual([]);
    expect(
      consoleErrors,
      `Console errors: ${consoleErrors.join("; ")}`
    ).toEqual([]);
  });

  test("Milestone 14: Clean Game Feel (FocusHome 3 Menit, Daily Quests, Sound Toggle, Zen Mode Z, Studio Rail & Boss Fight)", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    await page.goto("/");
    await dismissOnboardingIfVisible(page);

    // 1. Muat Modul Demo Instan lalu kembali ke Focus Home
    const nav = page.getByRole("navigation", { name: "Navigasi Utama" });
    await nav.getByRole("button", { name: /Upload Hub/i }).click();
    await page
      .getByRole("button", { name: /Muat Modul Demo Instan/i })
      .first()
      .click();
    await expect(
      page.getByRole("button", { name: /^Buka Modul$/i })
    ).toBeVisible({ timeout: 10_000 });
    await nav.getByRole("button", { name: /Focus Home/i }).click();

    // 2. Verifikasi Lanjut Belajar · 3 Menit & Daily Quests card
    await expect(
      page.getByRole("button", { name: /Lanjut Belajar · 3 Menit/i })
    ).toBeVisible();
    await expect(page.getByTestId("daily-quests-card")).toBeVisible();
    await expect(page.getByText(/Review 5 kartu flashcard/i)).toBeVisible();

    // 3. Verifikasi Sound Toggle di header
    const muteBtn = page.getByRole("button", { name: /Matikan efek suara/i });
    await expect(muteBtn).toBeVisible();
    await muteBtn.click();
    await expect(
      page.getByRole("button", { name: /Aktifkan efek suara/i })
    ).toBeVisible();
    await page.getByRole("button", { name: /Aktifkan efek suara/i }).click();

    // 4. Verifikasi Simplifikasi Rail: Studio collapsed default, terbuka saat diklik
    await expect(nav.getByRole("button", { name: /^Podcast$/i })).toHaveCount(0);
    await nav.getByRole("button", { name: /Toggle grup Studio/i }).click();
    await expect(nav.getByRole("button", { name: /^Podcast$/i })).toBeVisible();

    // 5. Buka Boss Fight dari FocusHome & verifikasi HP Bar Boss
    await page.getByRole("button", { name: /^Boss Fight$/i }).click();
    const startBossBtn = page.getByTestId("start-boss-fight-btn");
    await expect(startBossBtn).toBeVisible({ timeout: 10_000 });
    await startBossBtn.click();
    await expect(page.getByTestId("boss-hp-bar")).toBeVisible({
      timeout: 15_000,
    });

    // 6. Verifikasi Zen Mode shortcut 'Z' menyembunyikan sidebar & tombol keluar jelas
    await page.keyboard.press("z");
    await expect(page.getByTestId("zen-exit-button")).toBeVisible();
    await expect(nav).toHaveCount(0);

    // Keluar dari Zen Mode dengan klik tombol keluar
    await page.getByTestId("zen-exit-button").click();
    await expect(nav).toBeVisible();

    expect(pageErrors, `Page errors: ${pageErrors.join("; ")}`).toEqual([]);
    expect(
      consoleErrors,
      `Console errors: ${consoleErrors.join("; ")}`
    ).toEqual([]);
  });

  test("Milestone 15 (v2.6): Hapus Materi Konfirmasi Aman, Edit & Folder, Kesegaran Memori, Blitz 60s & Pomodoro Pill", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    await page.goto("/");
    await dismissOnboardingIfVisible(page);

    // 1. Muat Modul Demo Instan lalu kembali ke Focus Home
    const nav = page.getByRole("navigation", { name: "Navigasi Utama" });
    await nav.getByRole("button", { name: /Upload Hub/i }).click();
    await page
      .getByRole("button", { name: /Muat Modul Demo Instan/i })
      .first()
      .click();
    await expect(
      page.getByRole("button", { name: /^Buka Modul$/i })
    ).toBeVisible({ timeout: 10_000 });
    await nav.getByRole("button", { name: /Focus Home/i }).click();

    // 2. Verifikasi Pomodoro Pill di Header
    await page.getByTestId("pomodoro-pill-btn").click();
    await expect(page.getByTestId("pomodoro-popover")).toBeVisible();
    await page.getByTestId("pomodoro-pill-btn").click();

    // 3. Verifikasi Pangkat Modul & Kesegaran Memori + Edit Nama & Folder
    await expect(page.getByText(/Memori \d+%/i).first()).toBeVisible();
    await page
      .getByRole("button", { name: /Edit materi Neuroplastisitas/i })
      .click();
    const editModal = page.getByTestId("edit-module-modal");
    await expect(editModal).toBeVisible();
    await editModal.getByLabel(/Judul Materi/i).fill("Neurosains Belajar");
    await editModal.getByLabel(/Folder/i).fill("Psikologi");
    await editModal.getByTestId("save-module-edit-btn").click();
    await expect(editModal).toBeHidden();
    await expect(
      page.getByRole("heading", { name: "Neurosains Belajar" })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /^Psikologi$/i })
    ).toBeVisible();

    // 4. Uji Tantangan Kilat Blitz 60 Detik dari FocusHome
    await page.getByTestId("home-blitz-btn").click();
    const startBlitzBtn = page.getByTestId("start-blitz-btn");
    await expect(startBlitzBtn).toBeVisible({ timeout: 10_000 });
    await startBlitzBtn.click();
    await expect(page.getByTestId("blitz-hud")).toBeVisible({
      timeout: 10_000,
    });

    // Klik 1 opsi langsung lanjut (1-tap speedrun)
    await page
      .locator("button")
      .filter({ has: page.locator("span", { hasText: /^A$/ }) })
      .first()
      .click();

    // 5. Kembali ke FocusHome -> Hapus Materi lewat Konfirmasi Aman
    await nav.getByRole("button", { name: /Focus Home/i }).click();
    await page
      .getByRole("button", { name: /Hapus materi Neurosains Belajar/i })
      .click();
    const deleteModal = page.getByTestId("delete-module-modal");
    await expect(deleteModal).toBeVisible();
    await deleteModal.getByTestId("confirm-delete-module-btn").click();
    await expect(deleteModal).toBeHidden();
    await expect(page.getByText(/Daftar Modul Anda \(0\)/i)).toBeVisible();

    expect(pageErrors, `Page errors: ${pageErrors.join("; ")}`).toEqual([]);
    expect(
      consoleErrors,
      `Console errors: ${consoleErrors.join("; ")}`
    ).toEqual([]);
  });

  test("Milestone 16 (v2.7): Uji Jujur Flashcard, Coretan Hitung Kuis, Bedah Soal Step-by-Step, Tab Link URL, Kalender .ics & Bagikan Modul", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    await page.goto("/");
    await dismissOnboardingIfVisible(page);

    // 1. Upload Hub: Verifikasi Tab Link YouTube/Web + Bedah Soal Step-by-Step
    const nav = page.getByRole("navigation", { name: "Navigasi Utama" });
    await nav.getByRole("button", { name: /Upload Hub/i }).click();
    await page.getByRole("tab", { name: /Link YouTube \/ Web/i }).click();
    await expect(page.getByTestId("url-ingest-input")).toBeVisible();

    // Uji Bedah Soal Step-by-Step (bekerja offline fallback juga)
    await page.getByTestId("open-step-solver-btn").click();
    const solverModal = page.getByTestId("step-solver-modal");
    await expect(solverModal).toBeVisible();
    await solverModal
      .locator("#step-solver-input")
      .fill("Sebuah benda bermassa 4 kg didorong gaya 20 N pada bidang licin. Hitung percepatannya.");
    await solverModal.getByTestId("step-solver-submit-btn").click();
    await expect(
      solverModal.getByTestId("step-solver-active-step")
    ).toBeVisible({ timeout: 20_000 });
    await solverModal.getByTestId("step-solver-reveal-btn").click();
    await solverModal.getByTestId("step-solver-next-btn").click();
    await solverModal.getByRole("button", { name: /Tutup Bedah Soal/i }).click();
    await expect(solverModal).toBeHidden();

    // Muat Modul Demo Instan
    await page
      .getByRole("button", { name: /Muat Modul Demo Instan/i })
      .first()
      .click();
    await expect(
      page.getByRole("button", { name: /^Buka Modul$/i })
    ).toBeVisible({ timeout: 10_000 });

    // 2. Uji Mode Uji Jujur (Ketik Dulu) di Active Recall Flashcard
    await nav.getByRole("button", { name: /Active Recall FSRS/i }).click();
    await page.getByTestId("honest-mode-toggle").click();
    await expect(page.getByTestId("honest-recall-input")).toBeVisible();
    await page.getByTestId("honest-recall-input").fill("Kapasitas memori kerja sekitar 4 unit dan diatasi dengan chunking.");
    await page.getByRole("button", { name: /^Yakin/i }).click();
    await page.getByRole("button", { name: /Buka Jawaban/i }).click();
    await expect(page.getByTestId("honest-comparison-box")).toBeVisible();

    // 3. Uji Coretan Hitung (Scratchpad) di Kuis
    await nav.getByRole("button", { name: /Interleaved Quiz/i }).click();
    await page.getByTestId("quiz-preset-warmup").click();
    await page.getByTestId("scratchpad-toggle").click();
    await expect(page.getByTestId("quiz-scratchpad")).toBeVisible();

    // 4. Focus Home: Uji Pengingat Kalender .ics & Unduh Share Pack (.albetlearn.json)
    await nav.getByRole("button", { name: /Focus Home/i }).click();
    await page.getByTestId("calendar-ics-trigger").click();
    await expect(page.getByTestId("calendar-ics-popover")).toBeVisible();
    const icsDownloadPromise = page.waitForEvent("download");
    await page.getByTestId("download-ics-btn").click();
    const icsDownload = await icsDownloadPromise;
    expect(icsDownload.suggestedFilename()).toMatch(/\.ics$/);

    const shareDownloadPromise = page.waitForEvent("download");
    await page
      .getByRole("button", { name: /Bagikan materi Neuroplastisitas/i })
      .click();
    const shareDownload = await shareDownloadPromise;
    expect(shareDownload.suggestedFilename()).toMatch(/\.albetlearn\.json$/);

    expect(pageErrors, `Page errors: ${pageErrors.join("; ")}`).toEqual([]);
    expect(
      consoleErrors,
      `Console errors: ${consoleErrors.join("; ")}`
    ).toEqual([]);
  });

  test("Milestone 17 (v2.8): Sistem Rank Game (Iron->Mythic), Exam Countdown Planner H-X, Simulasi Tryout CBT, Multi-Source Selector & Cek Sumber Kartu", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto("/");
    await dismissOnboardingIfVisible(page);

    // 1. Uji Sistem Rank Game di Focus Home + buka Tangga Liga (Iron -> Mythic)
    await expect(page.getByTestId("home-rank-card")).toBeVisible();
    await expect(page.getByTestId("home-rank-card")).toContainText(/Iron III/i);
    await page.getByTestId("open-rank-ladder-btn").click();
    const rankDialog = page.getByRole("dialog", {
      name: /Liga Rank Belajar AlbetLearn\.ai/i,
    });
    await expect(rankDialog).toBeVisible();
    await expect(rankDialog).toContainText(/Iron/i);
    await expect(rankDialog).toContainText(/Diamond/i);
    await expect(rankDialog).toContainText(/Mythic/i);
    await rankDialog.getByRole("button", { name: /Tutup jendela rank/i }).click();
    await expect(rankDialog).toBeHidden();

    // 2. Muat Modul Demo Instan agar tersedia data untuk Exam Planner, CBT, Multi-Source & Sumber
    const nav = page.getByRole("navigation", { name: "Navigasi Utama" });
    await nav.getByRole("button", { name: /Upload Hub/i }).click();
    await page
      .getByRole("button", { name: /Muat Modul Demo Instan/i })
      .first()
      .click();
    await expect(
      page.getByRole("button", { name: /^Buka Modul$/i })
    ).toBeVisible({ timeout: 10_000 });

    // Verifikasi Multi-Source selector muncul di dalam Opsi Lanjutan saat sudah ada modul
    await page.getByTestId("upload-advanced-toggle").click();
    const multiSourceSelect = page.getByLabel("Tujuan Ekstraksi Modul");
    await expect(multiSourceSelect).toBeVisible();

    // 3. Uji tombol Cek Sumber langsung dari kartu Active Recall -> lompat ke tab Sumber terisi kata kunci
    await nav.getByRole("button", { name: /Active Recall FSRS/i }).click();
    await expect(page.getByTestId("verify-card-source-btn")).toBeVisible();
    await page.getByTestId("verify-card-source-btn").click();
    await expect(page.getByText(/Dokumen Sumber:/i)).toBeVisible();

    // 4. Focus Home: Atur Tanggal Ujian (H+5) di modal Edit Materi -> Exam Countdown Planner muncul
    await nav.getByRole("button", { name: /Focus Home/i }).click();
    await page
      .getByRole("button", { name: /Edit materi Neuroplastisitas/i })
      .click();
    const editModal = page.getByTestId("edit-module-modal");
    await expect(editModal).toBeVisible();
    const futureDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    await editModal.locator("#edit-module-exam-date").fill(futureDate);
    await editModal.getByRole("button", { name: /Simpan Perubahan/i }).click();
    await expect(editModal).toBeHidden();

    await expect(page.getByTestId("exam-countdown-planner")).toBeVisible();
    await expect(page.getByTestId("exam-countdown-planner")).toContainText(
      /Rencana Belajar Mundur Ujian/i
    );

    // 5. Uji Simulasi Tryout CBT Lintas Modul (setup -> jawab 1 soal + tandai ragu -> kumpulkan -> rapor + Rank XP)
    await page.getByTestId("open-cbt-tryout-btn").click();
    const cbtDialog = page.getByRole("dialog", {
      name: /Simulasi Tryout CBT Lintas Modul/i,
    });
    await expect(cbtDialog).toBeVisible();
    await cbtDialog.getByTestId("start-cbt-btn").click();
    await expect(cbtDialog.getByText(/Peta Nomor Soal/i)).toBeVisible();
    await cbtDialog.getByRole("button", { name: /Tandai Ragu-ragu/i }).click();
    await cbtDialog.locator(".game-option-tile").first().click();
    await cbtDialog.getByRole("button", { name: /Selesai & Nilai/i }).click();
    const confirmEarlyBtn = cbtDialog.getByRole("button", {
      name: /Ya, Kumpulkan/i,
    });
    if (await confirmEarlyBtn.isVisible().catch(() => false)) {
      await confirmEarlyBtn.click();
    }
    await expect(
      cbtDialog.getByText(/Rapor Simulasi Tryout CBT/i)
    ).toBeVisible();
    await cbtDialog.getByRole("button", { name: /^Selesai$/i }).click();
    await expect(cbtDialog).toBeHidden();

    expect(pageErrors, `Page errors: ${pageErrors.join("; ")}`).toEqual([]);
    expect(
      consoleErrors,
      `Console errors: ${consoleErrors.join("; ")}`
    ).toEqual([]);
  });

  test("Milestone 18 (Craft-Anything Interactive): Live Workspace Simulator di Landing, Command Bar Ctrl+K, & Uji Paham Kilat di Catatan", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));

    // 1. Uji Live Workspace Simulator langsung di Landing Page
    await page.goto("/");
    const sim = page.getByTestId("live-workspace-preview");
    await expect(sim).toBeVisible();
    await sim.getByRole("button", { name: /PPTX 32 slide/i }).click();
    await expect(sim).toContainText(/Hukum Newton/i);
    await sim.getByRole("button", { name: /Highlight → Tanya Tutor AI/i }).click();
    await expect(sim).toContainText(/dinding/i);
    await sim.getByRole("button", { name: /Flashcard 3D/i }).click();
    await sim.getByRole("button", { name: /Klik untuk balik kartu/i }).click();
    await expect(sim).toContainText(/Demo XP: \+5/i);
    await sim.getByRole("button", { name: /Kuis \(\+10 XP\)/i }).click();
    await sim.getByRole("button", { name: /Nol \(ΣF = 0\)/i }).click();
    await expect(sim).toContainText(/Demo XP: \+15/i);

    // 2. Masuk workspace & muat demo untuk uji Command Bar (Ctrl+K) & Uji Paham Kilat Catatan
    await dismissOnboardingIfVisible(page);
    const nav = page.getByRole("navigation", { name: "Navigasi Utama" });
    await nav.getByRole("button", { name: /Upload Hub/i }).click();
    await page
      .getByRole("button", { name: /Muat Modul Demo Instan/i })
      .first()
      .click();
    await expect(
      page.getByRole("button", { name: /^Buka Modul$/i })
    ).toBeVisible({ timeout: 10_000 });

    // Buka Command Palette lewat Ctrl+K -> cari Tangga Rank -> buka modal Rank
    await page.keyboard.press("Control+k");
    const cmdModal = page.getByTestId("command-palette-modal");
    await expect(cmdModal).toBeVisible();
    await cmdModal
      .getByRole("textbox", { name: /Cari perintah, modul, atau konsep/i })
      .fill("Tangga Rank");
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("dialog", { name: /Liga Rank Belajar AlbetLearn\.ai/i })
    ).toBeVisible();
    await page.keyboard.press("Escape");

    // 3. Buka Tab Catatan -> Uji Paham Kilat di bawah catatan & Anime Tutor AI (Sora/Ren/Hana + Voice Controls)
    await nav.getByRole("button", { name: /^Catatan$/i }).click();
    const quickCheck = page.getByTestId("notes-inline-quick-check");
    await expect(quickCheck).toBeVisible({ timeout: 10_000 });
    await quickCheck.locator("button").first().click();
    await expect(quickCheck).toContainText(/Tepat!|Belum tepat/i);

    // Single-Presence Rule: saat Tutor Sidebar terbuka di 1440px, floating Makima disembunyikan & Tutor Mic aktif
    await expect(page.getByTestId("floating-makima-companion")).toHaveCount(0);
    await expect(page.getByTestId("anime-tutor-stage")).toHaveCount(0);
    await expect(page.getByTestId("makima-custom-vrm-viewport")).toHaveCount(0);
    await expect(page.getByTestId("tutor-mic-btn")).toBeVisible();
    await expect(page.getByTestId("makima-2d-companion")).toHaveCount(0);

    // Tutup Tutor AI -> floating Makima muncul kembali (1 instance utuh)
    await page.getByRole("button", { name: /Tutup Tutor AI/i }).click();
    const makima2d = page.getByTestId("makima-2d-companion");
    await expect(makima2d).toBeVisible();
    await expect(makima2d).toHaveCount(1);

    // Hover untuk memunculkan Mini Control Pill (Ngobrol / Pose / Blink / Talk / Mute / Mini)
    await makima2d.hover();
    await expect(page.getByTestId("makima-mini-controls")).toBeVisible();
    const liveCanvas = page.getByTestId("makima-live-canvas-root");
    await expect(liveCanvas).toBeVisible();

    // Uji Pose Picker 21 Pose (termasuk 8 ekspresi baru Makima: smug, angry, annoyed, heart_hands) + Test Talk + Motion Mask
    await page.getByTestId("makima-pose-picker-btn").click();
    await expect(page.getByTestId("makima-pose-picker")).toBeVisible();
    await page.getByTestId("makima-pose-opt-smug").click();
    await expect(liveCanvas).toHaveAttribute("data-visual-pose", "smug");
    await expect(liveCanvas).toHaveAttribute("data-frame-url", /smug\.webp/);

    await page.getByTestId("makima-pose-opt-angry").click();
    await expect(liveCanvas).toHaveAttribute("data-visual-pose", "angry");
    await expect(liveCanvas).toHaveAttribute("data-frame-url", /angry\.webp/);

    await page.getByTestId("makima-pose-opt-tease").click();
    await expect(liveCanvas).toHaveAttribute("data-visual-pose", "tease");
    await expect(liveCanvas).toHaveAttribute("data-depth-active", "false");

    await page.getByTestId("makima-test-talk-btn").click();
    await expect(liveCanvas).toHaveAttribute(
      "data-frame-url",
      /tease_talk_(mid|open|o)\.webp/,
      { timeout: 4_000 }
    );
    await page.getByTestId("makima-test-talk-btn").click();

    await page.getByTestId("makima-pose-opt-side").click();
    await expect(liveCanvas).toHaveAttribute("data-visual-pose", "side");
    await expect(liveCanvas).toHaveAttribute("data-motion-mask-mode", "damped");

    await page.getByTestId("makima-pose-opt-idle").click();
    await page.getByTestId("makima-pose-picker-btn").click();

    // Buka & tutup drawer chat Makima (terpisah, ada Push-to-Talk Mic)
    await page.getByTestId("makima-chat-toggle-btn").click();
    const makimaDrawer = page.getByTestId("makima-chat-drawer");
    await expect(makimaDrawer).toBeVisible();
    await expect(makimaDrawer).toContainText(/Makima/i);
    await expect(page.getByTestId("makima-ptt-mic-btn")).toBeVisible();
    await makimaDrawer.getByRole("button", { name: /Tutup obrolan Makima/i }).click();
    await expect(makimaDrawer).toBeHidden();

    // Cek pengaturan Suara Natural, Tampilan, & Panel Terlipat Upload .vrm di Settings Studio
    await page.getByRole("button", { name: /Buka Settings Studio/i }).click();
    await page.getByRole("tab", { name: /Tampilan/i }).click();
    await expect(page.getByTestId("settings-makima-section")).toBeVisible();
    await expect(page.getByTestId("settings-test-voice-btn")).toBeVisible();
    await expect(page.getByTestId("settings-reset-makima-pos-btn")).toBeVisible();
    await page.getByTestId("settings-vrm-collapsible").click();
    await expect(page.getByTestId("upload-custom-vrm-btn")).toBeVisible();
    await page.getByRole("button", { name: /Tutup Settings Studio/i }).click();

    expect(pageErrors, `Page errors: ${pageErrors.join("; ")}`).toEqual([]);
    expect(
      consoleErrors,
      `Console errors: ${consoleErrors.join("; ")}`
    ).toEqual([]);
  });
});
