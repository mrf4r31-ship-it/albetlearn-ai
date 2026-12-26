import fs from "node:fs";
import { expect, test } from "@playwright/test";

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
      page.getByText(/Neuroplastisitas & Ilmu Memori Adaptif/i).first()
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

    // 4. Selesaikan 1 sesi Kuis & cek grafik diagnosis
    await nav.getByRole("button", { name: /Interleaved Quiz/i }).click();
    await expect(
      page.getByRole("heading", { name: /Interleaved Quiz/i })
    ).toBeVisible();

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
      page.getByRole("button", { name: /Generate Soal Tambahan AI/i })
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
});
