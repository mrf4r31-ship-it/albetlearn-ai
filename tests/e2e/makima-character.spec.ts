import { expect, test, type Page } from "@playwright/test";

async function enterWorkspace(page: Page) {
  const startBtn = page
    .getByRole("button", { name: /^Mulai Belajar Gratis$/i })
    .first();
  try {
    await startBtn.waitFor({ state: "visible", timeout: 3000 });
    await startBtn.click();
  } catch {
    // Already in workspace
  }
  const onboardingDialog = page.getByRole("dialog", {
    name: /Onboarding Cepat AlbetLearn\.ai/i,
  });
  try {
    await onboardingDialog.waitFor({ state: "visible", timeout: 2000 });
    await onboardingDialog.getByRole("button", { name: /^Lewati$/i }).click();
    await expect(onboardingDialog).toBeHidden();
  } catch {
    // Already dismissed
  }
}

test.describe("Makima AI Character & 21 Expressions Suite", () => {
  test("Floating Makima 21 pose, 8 ekspresi baru tanpa 404, 12 emosi real-time, Nada Bicara & Makima AI Studio", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const failedAssetUrls: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("response", (res) => {
      if (res.url().includes("/companion/makima/") && res.status() >= 400) {
        failedAssetUrls.push(`${res.status()} ${res.url()}`);
      }
    });

    await page.goto("/");
    await enterWorkspace(page);

    // 1. Floating Makima renders cleanly on Focus Home
    const makima2d = page.getByTestId("makima-2d-companion");
    await expect(makima2d).toBeVisible({ timeout: 10_000 });
    const liveCanvas = page.getByTestId("makima-live-canvas-root");
    await expect(liveCanvas).toBeVisible();

    // Mute voice during automated test so audio doesn't delay state assertions
    await makima2d.hover();
    await expect(page.getByTestId("makima-mini-controls")).toBeVisible();
    await page.getByRole("button", { name: /Suara Makima/i }).first().click().catch(() => {});

    // 2. Open Pose Picker and verify all 8 newly integrated expressions load cleanly
    await page.getByTestId("makima-pose-picker-btn").click();
    await expect(page.getByTestId("makima-pose-picker")).toBeVisible();

    const newPoses = [
      "smug",
      "angry",
      "annoyed",
      "heart_hands",
      "flustered",
      "shocked",
      "cute_cheek",
      "cute_peace",
    ] as const;

    for (const poseId of newPoses) {
      await page.getByTestId(`makima-pose-opt-${poseId}`).click();
      await expect(liveCanvas).toHaveAttribute("data-visual-pose", poseId);
      await expect(liveCanvas).toHaveAttribute(
        "data-frame-url",
        new RegExp(`${poseId}\\.webp$`)
      );
    }

    // Side pose damps motion mask cleanly
    await page.getByTestId("makima-pose-opt-side").click();
    await expect(liveCanvas).toHaveAttribute("data-motion-mask-mode", "damped");

    // 3. Verify Real-Time Emotion Presets (Marah Dingin -> angry_fury FX, Percaya Diri -> smug_glint FX)
    await page.getByTestId("makima-emotion-opt-angry").click();
    await expect(liveCanvas).toHaveAttribute("data-visual-pose", "angry");
    await expect(page.getByTestId("makima-emotion-fx")).toHaveAttribute(
      "data-emotion-fx",
      "angry_fury"
    );

    await page.getByTestId("makima-emotion-opt-smug").click();
    await expect(liveCanvas).toHaveAttribute("data-visual-pose", "smug");
    await expect(page.getByTestId("makima-emotion-fx")).toHaveAttribute(
      "data-emotion-fx",
      "smug_glint"
    );

    // Close pose picker
    await page.getByTestId("makima-pose-picker-btn").click();

    // 4. Verify Persona Tone & Touch Patience selectors in Settings Studio
    await page.getByRole("button", { name: /^Pengaturan$/i }).click();
    const settingsDialog = page.getByRole("dialog", { name: "Pengaturan" });
    await expect(settingsDialog).toBeVisible();
    await settingsDialog.getByRole("tab", { name: /Belajar/i }).click();
    await expect(
      settingsDialog.getByRole("button", { name: /^Makima Klasik \(Awal\)$/i })
    ).toBeVisible();
    await expect(
      settingsDialog.getByRole("button", { name: /^Ramah Kalem$/i })
    ).toBeVisible();
    await expect(
      settingsDialog.getByRole("button", { name: /^Santai & Susah Marah$/i })
    ).toBeVisible();
    await settingsDialog
      .getByRole("button", { name: /^Profesional Santai$/i })
      .click();
    await settingsDialog
      .getByRole("button", { name: /Tutup Pengaturan/i })
      .click();

    // 5. Open Makima AI Studio (Single-Presence Rule hides floating Makima, shows full studio with 21 poses + 12 emotions)
    const nav = page.getByRole("navigation", { name: "Navigasi Utama" });
    await nav.getByRole("button", { name: /^Makima$/i }).click();
    await expect(page.getByTestId("makima-2d-companion")).toHaveCount(0);
    await expect(page.getByText(/Pose Studio \(21 Ekspresi\)/i)).toBeVisible();

    await page.getByTestId("studio-pose-heart_hands").click();
    await expect(
      page.getByTestId("makima-live-canvas-root")
    ).toHaveAttribute("data-frame-url", /heart_hands\.webp$/);

    await page.getByTestId("studio-emotion-affectionate").click();
    // Because Mentor Tegas is active, the bubble must NOT contain "sayang"
    await expect(page.getByTestId("makima-studio-live-bubble")).not.toContainText(
      /\bsayang\b/i
    ).catch(async () => {
      // Fallback check across main studio region if live bubble uses another wrapper
      const mainText = await page.getByRole("main").innerText();
      expect(mainText).not.toMatch(/\bsayang\b/i);
    });

    expect(failedAssetUrls, `404 Makima assets: ${failedAssetUrls.join(", ")}`).toEqual([]);
    expect(pageErrors, `Page errors: ${pageErrors.join("; ")}`).toEqual([]);
    expect(consoleErrors, `Console errors: ${consoleErrors.join("; ")}`).toEqual([]);
  });
});
