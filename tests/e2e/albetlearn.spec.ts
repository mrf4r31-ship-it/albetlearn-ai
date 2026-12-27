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
        .getByText(/Neuroplastisitas & Ilmu Memori Adaptif/i)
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

    // Pilih cepat 5 soal & klik Mulai Kuis
    await page.getByRole("button", { name: /^5$/ }).click();
    await page.getByRole("button", { name: /Mulai Kuis \(5 Soal\)/i }).click();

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
      page.getByRole("heading", { name: /Heatmap Aktivitas 30 Hari/i })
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

    // Cek AuthModal (Google OAuth + Email/Password + Lanjut sebagai Tamu)
    await page
      .getByRole("button", { name: /Masuk atau status Mode Tamu/i })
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

    // Buka Mode Interleaved Quiz
    await nav.getByRole("button", { name: /Interleaved Quiz/i }).click();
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

  test("Deep Navy Design System & Landing Showcase #fitur interaktif (desktop & mobile) tanpa console error", async ({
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

    // 2. Uji 5 tab interactive feature showcase di #fitur
    const tablist = page.getByRole("tablist", {
      name: /Showcase Fitur AlbetLearn\.ai/i,
    });
    await tablist
      .getByRole("tab", { name: /Knowledge Graph & FIRe/i })
      .click();
    await expect(
      page.getByText(/SIMULASI PETA PRASYARAT & FIRE/i)
    ).toBeVisible();

    await tablist.getByRole("tab", { name: /Active Recall FSRS/i }).click();
    await expect(
      page.getByText(/COBA BALIK KARTU CLOZE INTERAKTIF/i)
    ).toBeVisible();
    await page.getByRole("button", { name: /Klik untuk balik/i }).click();
    await expect(page.getByText(/Long-Term Potentiation \(LTP\)/i)).toBeVisible();

    await tablist
      .getByRole("tab", { name: /Kuis Adaptif & Diagnosis/i })
      .click();
    await expect(
      page.getByText(/ATUR KESULITAN & JUMLAH SOAL \(3–30\)/i)
    ).toBeVisible();

    await tablist.getByRole("tab", { name: /Feynman AI & Cram H-1/i }).click();
    await expect(
      page.getByText(/TUTOR SOCRATIC & DRILL CRAM H-1/i)
    ).toBeVisible();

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
});
