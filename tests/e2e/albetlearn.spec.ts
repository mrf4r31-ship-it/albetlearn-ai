import fs from "node:fs";
import { expect, test } from "@playwright/test";

test.describe("AlbetLearn.ai End-to-End Flow", () => {
  test("Muat Demo, Persist Preset & Tema, Active Recall (Salah+Yakin), Kuis Diagnosis, dan Export JSON tanpa console error", async ({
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

    // 1. Buka aplikasi & Muat Modul Demo Instan
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: /Upload Hub & Ingesti AI/i })
    ).toBeVisible();

    await page
      .getByRole("button", { name: /Muat Modul Demo Instan/i })
      .first()
      .click();

    await expect(
      page.getByText(/Neuroplastisitas & Ilmu Memori Adaptif/i).first()
    ).toBeVisible({ timeout: 10_000 });

    // Buka modul ke ruang belajar (Knowledge Graph)
    await page.getByRole("button", { name: /^Buka Modul$/i }).click();
    await expect(
      page.getByRole("heading", { name: /Knowledge Graph & FIRe/i })
    ).toBeVisible();

    // 2. Ubah Preset & Tema di Settings Studio lalu verifikasi tetap bertahan setelah reload
    await page.getByRole("button", { name: /Buka Settings Studio/i }).click();
    const dialog = page.getByRole("dialog", { name: "Settings Studio" });
    await expect(dialog).toBeVisible();

    // Pilih preset Kebut Ujian (H-1) -> Knowledge Graph otomatis disembunyikan, Recall/Quiz/Cram tetap aktif
    await dialog.getByRole("button", { name: /Kebut Ujian \(H-1\)/i }).click();

    // Buka tab Tampilan & Data lalu pilih tema AMOLED
    await dialog.getByRole("tab", { name: /Tampilan/i }).click();
    await dialog.getByRole("button", { name: /^AMOLED$/i }).click();

    // Pastikan atribut tema langsung berubah real-time
    await expect(page.locator("html")).toHaveAttribute("data-theme", "amoled");

    // Tutup Settings Studio lalu reload halaman
    await dialog.getByRole("button", { name: /Tutup Settings Studio/i }).click();
    await page.reload();

    // Verifikasi tema AMOLED & preset Kebut Ujian (H-1) tetap bertahan pasca reload
    await expect(page.locator("html")).toHaveAttribute("data-theme", "amoled");
    await expect(page.getByText(/Kebut Ujian \(H-1\)/i).first()).toBeVisible();
    // Knowledge Graph tetap tersembunyi di navigasi karena dimatikan oleh preset Kebut Ujian (H-1)
    const nav = page.getByRole("navigation", { name: "Navigasi Utama" });
    await expect(
      nav.getByRole("button", { name: /Knowledge Graph/i })
    ).toHaveCount(0);
    await expect(
      nav.getByRole("button", { name: /Active Recall FSRS/i })
    ).toBeVisible();

    // 3. Selesaikan 2 kartu Active Recall (termasuk skenario Salah + Yakin)
    await nav.getByRole("button", { name: /Active Recall FSRS/i }).click();
    await expect(
      page.getByRole("heading", { name: /Active Recall FSRS/i })
    ).toBeVisible();

    // Kartu 1: Wajib pilih keyakinan sebelum buka jawaban -> pilih Yakin -> Buka Jawaban -> Salah (Miskonsepsi Aktif)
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

    // Kartu 2: Pilih Ragu -> Buka Jawaban -> Benar
    await page.getByRole("button", { name: /^Ragu/i }).click();
    await page.getByRole("button", { name: /Buka Jawaban/i }).click();
    await page.getByRole("button", { name: /^Benar/i }).click();

    await expect(page.getByText(/Selesai:\s*2/i)).toBeVisible();

    // 4. Selesaikan 1 sesi Kuis & cek grafik diagnosis
    await nav.getByRole("button", { name: /Interleaved Quiz/i }).click();
    await expect(
      page.getByRole("heading", { name: /Interleaved Quiz/i })
    ).toBeVisible();

    // Jawab seluruh 5 soal modul demo (campuran pilihan ganda, benar/salah, esai, studi kasus)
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
        const compareBtn = page.getByRole("button", {
          name: /Bandingkan dengan Kunci Rubrik/i,
        });
        await compareBtn.click();
        await page
          .getByRole("button", { name: /Jawaban Saya Tepat/i })
          .click();
      } else {
        // Pilihan ganda / Benar-Salah: pilih opsi pertama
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

      // Tunggu panel pembahasan instan selesai menulis IndexedDB lalu lanjut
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

    // 5. Jalankan Export Backup JSON dan verifikasi file serta bebas console error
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

    await expect(
      settingsDialog.getByText(/Backup diekspor ke albetlearn-backup-/i)
    ).toBeVisible();

    expect(pageErrors, `Page errors: ${pageErrors.join("; ")}`).toEqual([]);
    expect(
      consoleErrors,
      `Console errors: ${consoleErrors.join("; ")}`
    ).toEqual([]);
  });
});
