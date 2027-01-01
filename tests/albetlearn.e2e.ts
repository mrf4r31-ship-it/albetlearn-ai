import { beforeEach, describe, test } from "@e2e-dev/web";
import { expect } from "e2e";

describe("AlbetLearn.ai", { tags: ["smoke", "ui"] }, () => {
  beforeEach(async ({ app }) => {
    await app.open("/");
  });

  test("renders landing showcase with Obsidian default theme, skip link, and zero overflow", async ({
    screen,
    browser,
  }) => {
    await screen.getByRole("main").waitFor();

    await expect(browser).toHaveTitle(/AlbetLearn\.ai/);
    await expect(
      screen.getByRole("link", "Lewati ke konten utama")
    ).toBeAttached();
    await expect(
      screen.getByRole("heading", /Ubah Materi Panjang Jadi/, { level: 1 })
    ).toBeVisible();
    await expect(
      screen.getByRole("button", "Mulai Belajar Gratis").first()
    ).toBeVisible();
    await expect
      .poll(async () =>
        browser.evaluate(() => document.documentElement.dataset.theme ?? null)
      )
      .toBe("obsidian");
    await expect
      .poll(async () =>
        browser.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth + 1
        )
      )
      .toBe(true);
  });

  test("toggles theme between Obsidian and Light Navy on landing page", async ({
    screen,
    browser,
  }) => {
    const themeToggle = screen.getByRole(
      "button",
      "Ganti tema Deep Navy atau Light Navy"
    );
    await themeToggle.waitFor();

    await themeToggle.tap();

    await expect
      .poll(async () =>
        browser.evaluate(() => document.documentElement.dataset.theme ?? null)
      )
      .toBe("light");
    await expect(themeToggle).toHaveAttribute(
      "title",
      "Beralih ke Obsidian Bento"
    );
  });

  test("switches themes (Obsidian, Deep Navy, Light Navy) in Settings Studio and persists after reload", async ({
    app,
    screen,
    browser,
  }) => {
    await screen.getByRole("button", "Mulai Belajar Gratis").first().tap();
    const skipBtn = screen.getByRole("button", "Lewati");
    await skipBtn.waitFor();
    await skipBtn.tap();
    await screen
      .getByRole("dialog", "Apa tujuan belajarmu hari ini?")
      .waitFor({ state: "hidden" });

    // Open Settings Studio via Topbar overflow menu
    await screen.getByTestId("topbar-more-btn").tap();
    await screen
      .getByTestId("topbar-more-menu")
      .getByRole("button", "Pengaturan")
      .tap();
    await screen.getByTestId("settings-theme-obsidian").waitFor();

    // Switch to Deep Navy ("dark")
    await screen.getByTestId("settings-theme-dark").tap();
    await expect
      .poll(async () =>
        browser.evaluate(() => document.documentElement.dataset.theme ?? null)
      )
      .toBe("dark");

    // Switch to Light Navy ("light")
    await screen.getByTestId("settings-theme-light").tap();
    await expect
      .poll(async () =>
        browser.evaluate(() => document.documentElement.dataset.theme ?? null)
      )
      .toBe("light");

    // Reload app and verify theme persists
    await app.open("/");
    await screen.getByRole("main").waitFor();

    await expect
      .poll(async () =>
        browser.evaluate(() => document.documentElement.dataset.theme ?? null)
      )
      .toBe("light");

    // Switch back to Obsidian and verify persistence
    await screen.getByTestId("topbar-more-btn").tap();
    await screen
      .getByTestId("topbar-more-menu")
      .getByRole("button", "Pengaturan")
      .tap();
    await screen.getByTestId("settings-theme-obsidian").tap();
    await expect
      .poll(async () =>
        browser.evaluate(() => document.documentElement.dataset.theme ?? null)
      )
      .toBe("obsidian");
  });

  test("expands a collapsed FAQ item and updates aria-expanded", async ({
    screen,
  }) => {
    const faqButton = screen.getByRole(
      "button",
      "Apakah bisa dipakai saat offline atau sinyal tidak stabil?"
    );
    await faqButton.scrollIntoView();

    await faqButton.tap();

    await expect(faqButton).toHaveAttribute("aria-expanded", "true");
    await expect(screen.getByText(/IndexedDB \(AlbetLearnDB\)/)).toBeVisible();
  });

  test("dismisses first-run onboarding modal with Escape key", async ({
    screen,
  }) => {
    await screen.getByRole("button", "Mulai Belajar Gratis").first().tap();
    const onboarding = screen.getByRole(
      "dialog",
      "Apa tujuan belajarmu hari ini?"
    );
    await onboarding.waitFor();

    await onboarding.press("Escape");

    await expect(onboarding).toBeHidden();
    await expect(screen.getByRole("main")).toBeVisible();
  });

  test("navigates all 5 main screens with zero overflow, valid mobile pill dock, and zero floating overlap", async ({
    screen,
    browser,
  }) => {
    await screen.getByRole("button", "Coba Modul Demo Instan").tap();
    const skipOnboarding = screen.getByRole("button", "Lewati");
    await skipOnboarding.waitFor();
    await skipOnboarding.tap();
    await screen
      .getByRole("dialog", "Apa tujuan belajarmu hari ini?")
      .waitFor({ state: "hidden" });

    const isMobile = await browser.evaluate(() => window.innerWidth < 768);
    const navTo = async (desktopTestId: string, mobileLabel: string) => {
      if (isMobile) {
        await screen
          .getByTestId("mobile-bottom-nav")
          .getByRole("button", mobileLabel)
          .tap();
      } else {
        await screen.getByTestId(desktopTestId).tap();
      }
    };

    const assertCleanViewportAndNoOverlap = async (
      protectedSelectors: string[]
    ) => {
      const check = await browser.evaluate((selectors: string[]) => {
        const overflowPx = Math.max(
          0,
          Math.round(document.documentElement.scrollWidth - window.innerWidth)
        );
        const floatingEl = document.querySelector(
          '[data-testid="makima-2d-companion"], [data-testid="makima-speech-bubble"]'
        );
        let overlapDetected = false;
        if (floatingEl) {
          const fRect = floatingEl.getBoundingClientRect();
          if (fRect.width > 0 && fRect.height > 0) {
            for (const sel of selectors) {
              const target = document.querySelector(sel);
              if (!target) continue;
              const tRect = target.getBoundingClientRect();
              const horiz = fRect.left < tRect.right && fRect.right > tRect.left;
              const vert = fRect.top < tRect.bottom && fRect.bottom > tRect.top;
              if (horiz && vert) {
                overlapDetected = true;
              }
            }
          }
        }
        const unlabeledIcons: string[] = [];
        for (const btn of Array.from(document.querySelectorAll("button"))) {
          const r = btn.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          const text = (btn.innerText || "").trim();
          const label =
            btn.getAttribute("aria-label") ||
            btn.getAttribute("aria-labelledby") ||
            btn.getAttribute("title") ||
            "";
          if (!text && !label) {
            unlabeledIcons.push(btn.getAttribute("data-testid") || "button");
          }
        }
        return { overflowPx, overlapDetected, unlabeledIcons };
      }, protectedSelectors);

      expect(check.overflowPx).toBeLessThanOrEqual(1);
      expect(check.overlapDetected).toBe(false);
      expect(check.unlabeledIcons).toEqual([]);
    };

    // 1. Beranda
    await navTo("nav-beranda-btn", "Beranda");
    await screen.getByTestId("home-rank-card").waitFor();
    await assertCleanViewportAndNoOverlap([
      '[data-testid="home-rank-card"]',
      '[data-testid="daily-quests-card"]',
      '[data-testid="smart-continue-btn"]',
    ]);

    // 2. Materi
    await navTo("nav-materi-btn", "Materi");
    await screen.getByTestId("materi-subtab-upload").waitFor();
    await assertCleanViewportAndNoOverlap(['[data-testid="upload-tab-file"]']);

    // 3. Belajar (Peta Konsep -> Catatan)
    await navTo("nav-belajar-btn", "Belajar");
    await screen.getByTestId("belajar-tab-notes").waitFor();
    await assertCleanViewportAndNoOverlap(['[data-testid="belajar-horizontal-tabs"]']);

    // 4. Makima AI Studio
    await navTo("nav-ai-studio-btn", "Makima");
    await screen.getByTestId("makima-ai-studio-page").waitFor();
    await assertCleanViewportAndNoOverlap(['[data-testid="ai-studio-character-stage"]']);

    // 5. Progres
    await navTo("nav-progres-btn", "Progres");
    await screen.getByTestId("expedition-chests").waitFor();
    await assertCleanViewportAndNoOverlap([
      '[data-testid="expedition-chests"]',
      '[data-testid="calibration-widget"]',
    ]);

    if (isMobile) {
      const dockWidth = await browser.evaluate(() => {
        const nav = document.querySelector('[data-testid="mobile-bottom-nav"]');
        return nav ? Math.round(nav.getBoundingClientRect().width) : 0;
      });
      expect(dockWidth).toBeGreaterThan(200);
      expect(dockWidth).toBeLessThanOrEqual(362);
    }
  });

  test("runs Peta Konsep, Flashcard Duel, and Boss Arena interactions cleanly", async ({
    app,
    screen,
    browser,
  }) => {
    await screen.getByRole("button", "Coba Modul Demo Instan").tap();
    const skipOnboarding = screen.getByRole("button", "Lewati");
    await skipOnboarding.waitFor();
    await skipOnboarding.tap();
    await screen
      .getByRole("dialog", "Apa tujuan belajarmu hari ini?")
      .waitFor({ state: "hidden" });

    // Peta Konsep active + all 4 extra modes directly visible without hidden dropdown
    await expect(screen.getByRole("heading", "Peta Konsep")).toBeVisible();
    await expect(screen.getByTestId("belajar-extra-podcast")).toBeVisible();
    await expect(screen.getByTestId("belajar-extra-blurting")).toBeVisible();
    await expect(screen.getByTestId("belajar-extra-feynman")).toBeVisible();
    await expect(screen.getByTestId("belajar-extra-cram")).toBeVisible();

    // Verify expanding floating Makima shows BOTH live character AND movable/resizable Chat Window cleanly on desktop & mobile!
    const makimaMini = screen.getByTestId("makima-2d-minimized");
    await makimaMini.tap();
    await screen.getByTestId("makima-chat-drawer").waitFor();
    await expect(screen.getByTestId("makima-2d-companion")).toBeVisible();
    await expect(screen.getByTestId("makima-chat-drag-handle")).toBeVisible();
    await expect(screen.getByTestId("makima-chat-resize-handle")).toBeVisible();
    await app.screenshot("makima-expanded-with-chat");

    const beforeBounds = await browser.evaluate(() => {
      const el = document.querySelector('[data-testid="makima-chat-drawer"]');
      const ch = document.querySelector('[data-testid="makima-2d-companion"]');
      if (!el || !ch) return null;
      const r = el.getBoundingClientRect();
      const cr = ch.getBoundingClientRect();
      return {
        left: Math.round(r.left),
        right: Math.round(r.right),
        width: Math.round(r.width),
        height: Math.round(r.height),
        charWidth: Math.round(cr.width),
        charHeight: Math.round(cr.height),
        vw: window.innerWidth,
      };
    });
    expect(beforeBounds).not.toBeNull();
    expect(beforeBounds!.left).toBeGreaterThanOrEqual(0);
    expect(beforeBounds!.right).toBeLessThanOrEqual(beforeBounds!.vw + 1);
    expect(beforeBounds!.charWidth).toBeGreaterThan(40);
    expect(beforeBounds!.charHeight).toBeGreaterThan(70);

    // Toggle chat size (grow/shrink) and verify it updates cleanly within viewport
    await screen.getByTestId("makima-chat-size-toggle").tap();
    const afterBounds = await browser.evaluate(() => {
      const el = document.querySelector('[data-testid="makima-chat-drawer"]');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        left: Math.round(r.left),
        right: Math.round(r.right),
        width: Math.round(r.width),
        height: Math.round(r.height),
        vw: window.innerWidth,
      };
    });
    expect(afterBounds).not.toBeNull();
    expect(afterBounds!.left).toBeGreaterThanOrEqual(0);
    expect(afterBounds!.right).toBeLessThanOrEqual(afterBounds!.vw + 1);
    expect(
      afterBounds!.width !== beforeBounds!.width ||
        afterBounds!.height !== beforeBounds!.height
    ).toBe(true);

    await screen.getByRole("button", "Tutup obrolan Makima").tap();
    await screen.getByTestId("makima-chat-drawer").waitFor({ state: "hidden" });

    // Switch to Flashcard Duel
    await screen.getByTestId("belajar-tab-recall").tap();
    await screen.getByTestId("monster-lupa-hud").waitFor();
    await expect(screen.getByTestId("player-shields")).toBeVisible();
    await expect(screen.getByTestId("monster-lupa-hp")).toBeVisible();

    // Switch to Boss Arena and verify setup + launch
    await screen.getByTestId("belajar-tab-boss").tap();
    await screen.getByTestId("boss-arena-setup").waitFor();
    await expect(screen.getByTestId("start-boss-fight-btn")).toBeVisible();

    // Verify 0px overflow
    await expect
      .poll(async () =>
        browser.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth + 1
        )
      )
      .toBe(true);
  });

  test("opens command palette with Ctrl+K / trigger and restores focus on Escape", async ({
    screen,
  }) => {
    await screen.getByRole("button", "Mulai Belajar Gratis").first().tap();
    await screen.getByRole("button", "Lewati").tap();
    await screen
      .getByRole("dialog", "Apa tujuan belajarmu hari ini?")
      .waitFor({ state: "hidden" });

    const trigger = screen.getByTestId("open-command-palette-btn");
    await trigger.tap();
    const palette = screen.getByTestId("command-palette-modal");
    await palette.waitFor();
    await expect(screen.getByRole("listbox")).toBeVisible();

    await screen
      .getByLabel("Cari perintah, modul, atau konsep")
      .press("Escape");

    await expect(palette).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test("toggles Zen Mode on and off cleanly", async ({ screen }) => {
    await screen.getByRole("button", "Mulai Belajar Gratis").first().tap();
    await screen.getByRole("button", "Lewati").tap();
    await screen
      .getByRole("dialog", "Apa tujuan belajarmu hari ini?")
      .waitFor({ state: "hidden" });

    await screen.getByTestId("topbar-more-btn").tap();
    await screen
      .getByTestId("topbar-more-menu")
      .getByRole("button", /Mode Zen/)
      .tap();
    const exitZen = screen.getByTestId("zen-exit-button");
    await exitZen.waitFor();

    await exitZen.tap();

    await expect(exitZen).toBeHidden();
  });

  test("universal Materi tabs (File, Multi-Link, Teks/Suara, Foto Screenshot, Topik AI, Sumber) render cleanly with zero overflow", async ({
    app,
    screen,
    browser,
  }) => {
    await screen.getByRole("button", "Coba Modul Demo Instan").tap();
    await screen.getByRole("button", "Lewati").tap();
    await screen
      .getByRole("dialog", "Apa tujuan belajarmu hari ini?")
      .waitFor({ state: "hidden" });

    const isMobile = await browser.evaluate(() => window.innerWidth < 768);
    if (isMobile) {
      await screen
        .getByTestId("mobile-bottom-nav")
        .getByRole("button", "Materi")
        .tap();
    } else {
      await screen.getByTestId("nav-materi-btn").tap();
    }

    await screen.getByTestId("upload-tab-file").waitFor();
    await app.screenshot("materi-tab-file");

    // Link tab + add extra URL input
    await screen.getByTestId("upload-tab-url").tap();
    await expect(screen.getByTestId("url-ingest-input")).toBeVisible();
    await screen.getByTestId("add-extra-url-btn").tap();
    await app.screenshot("materi-tab-link");

    // Teks tab + clipboard & voice dictation buttons
    await screen.getByTestId("upload-tab-paste").tap();
    await expect(screen.getByTestId("paste-clipboard-btn")).toBeVisible();
    await expect(screen.getByTestId("voice-dictate-btn")).toBeVisible();

    // Foto tab + screenshot paste button
    await screen.getByTestId("upload-tab-image").tap();
    await expect(screen.getByTestId("paste-screenshot-btn")).toBeVisible();

    // Topik AI tab
    await screen.getByTestId("upload-tab-topic").tap();
    await expect(screen.getByTestId("topic-title-input")).toBeVisible();

    // Sumber sub-tab + append panel toggle
    await screen.getByTestId("materi-subtab-source").tap();
    await screen.getByTestId("source-append-toggle").tap();

    // Zero horizontal overflow
    await expect
      .poll(async () =>
        browser.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth + 1
        )
      )
      .toBe(true);
  });

  test("unrestricted AI Agent controls all features automatically (navigation, mastery, resize, zero disconnect)", async ({
    app,
    screen,
    browser,
  }) => {
    await screen.getByRole("button", "Coba Modul Demo Instan").tap();
    await screen.getByRole("button", "Lewati").tap();
    await screen
      .getByRole("dialog", "Apa tujuan belajarmu hari ini?")
      .waitFor({ state: "hidden" });

    // 0. Verify upgraded Quiz setup UI: 100-question capacity + 5 selectable question types
    await screen.getByTestId("belajar-tab-quiz").tap();
    await screen.getByTestId("quiz-presets-grid").waitFor();
    await expect(screen.getByTestId("quiz-quick-type-bar")).toBeVisible();
    await screen.getByTestId("quiz-quick-type-benar_salah").tap();
    await screen.getByTestId("quiz-manual-toggle").tap();
    await screen.getByTestId("quiz-manual-panel").waitFor();
    await expect(screen.getByTestId("quiz-type-studi_kasus")).toBeVisible();
    const maxAttr = await browser.evaluate(() => {
      const inp = document.querySelector<HTMLInputElement>("#quiz-count-input");
      return inp ? Number(inp.max) : 0;
    });
    expect(maxAttr).toBe(100);
    await screen.getByRole("button", "100").tap();
    const currentCountVal = await browser.evaluate(() => {
      const inp = document.querySelector<HTMLInputElement>("#quiz-count-input");
      return inp ? Number(inp.value) : 0;
    });
    expect(currentCountVal).toBe(100);

    // Open Makima floating chat
    await screen.getByTestId("makima-2d-minimized").tap();
    await screen.getByTestId("makima-chat-drawer").waitFor();
    await expect(screen.getByTestId("makima-live-mood-badge")).toBeVisible();

    const input = screen.getByLabel("Kirim pesan ke Makima");

    // 1. Short casual navigation ("ke beranda" & "fitur belajar") executes automatically with zero disconnect
    await input.fill("ke beranda");
    await screen.getByLabel("Kirim ke Makima").tap();
    await screen.getByTestId("smart-continue-btn").waitFor();

    await input.fill("fitur belajar");
    await screen.getByLabel("Kirim ke Makima").tap();
    await screen.getByTestId("belajar-tab-graph").waitFor();

    // 2. Previously restricted commands now execute freely on user request:
    // Mark all concepts mastered + resize companion to full scale
    await input.fill("Tandai semua konsep dikuasai");
    await screen.getByLabel("Kirim ke Makima").tap();

    await input.fill("Iya penuhi seluruh layar");
    await screen.getByLabel("Kirim ke Makima").tap();

    // Assert zero raw [ACTION: / [META: leak and zero integrity block banner!
    const drawerText = await browser.evaluate(() => {
      const el = document.querySelector('[data-testid="makima-chat-drawer"]');
      return el ? el.textContent || "" : "";
    });
    expect(drawerText).not.toContain("[ACTION:");
    expect(drawerText).not.toContain("[META:");
    expect(drawerText).not.toContain("Navigasi belum terhubung");
    expect(drawerText).not.toContain("Proteksi Anti-Curang");
    await app.screenshot("makima-full-agent-control");

    // 3. AI Agent Autopilot: jump to Upload -> Link tab & launch a typed 15-question quiz directly
    await input.fill("Buka tab link");
    await screen.getByLabel("Kirim ke Makima").tap();
    await screen.getByTestId("url-ingest-input").waitFor();

    await input.fill("Mulai kuis 15 soal pilihan ganda");
    await screen.getByLabel("Kirim ke Makima").tap();
    await screen.getByTestId("belajar-tab-quiz").waitFor();

    const finalDrawerText = await browser.evaluate(() => {
      const el = document.querySelector('[data-testid="makima-chat-drawer"]');
      return el ? el.textContent || "" : "";
    });
    expect(finalDrawerText).not.toContain("Navigasi belum terhubung");
  });

  test("Podcast Bareng Makima interactive host & full-screen character resize work cleanly across viewports", async ({
    app,
    screen,
    browser,
  }) => {
    await screen.getByRole("button", "Coba Modul Demo Instan").tap();
    await screen.getByRole("button", "Lewati").tap();
    await screen
      .getByRole("dialog", "Apa tujuan belajarmu hari ini?")
      .waitFor({ state: "hidden" });

    // 1. Open Podcast mode and verify Real-Time Interactive Live Podcast Studio, Topic Agenda, & zero duplicate Makima
    await screen.getByRole("button", "Podcast").tap();
    await screen.getByTestId("podcast-makima-host-stage").waitFor();
    await expect(screen.getByTestId("podcast-live-qa")).toBeVisible();
    await expect(screen.getByTestId("podcast-live-toggle-btn")).toBeVisible();
    await expect(screen.getByTestId("podcast-topic-agenda")).toBeVisible();
    await expect(screen.getByTestId("podcast-mic-btn")).toBeVisible();

    const hasDuplicateFloatingMakima = await browser.evaluate(() =>
      Boolean(document.querySelector('[data-testid="makima-companion-layer"]'))
    );
    expect(hasDuplicateFloatingMakima).toBe(false);

    await expect
      .poll(async () =>
        browser.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth + 1
        )
      )
      .toBe(true);
    await app.screenshot("podcast-makima-host");

    // 2. Send a real-time Co-Host message & verify Host Makima goes ON AIR and replies cleanly (no raw tags)
    await screen
      .getByTestId("podcast-host-input")
      .fill("Kasih analogi kocak biar gampang inget");
    await screen.getByTestId("podcast-host-send").tap();
    await expect(screen.getByTestId("podcast-onair-timer")).toBeVisible();
    await expect
      .poll(async () =>
        browser.evaluate(() => {
          const el = document.querySelector('[data-testid="podcast-live-qa"]');
          const txt = el?.textContent || "";
          return (
            txt.includes("Kasih analogi kocak") &&
            !txt.includes("[META:") &&
            !txt.includes("[ACTION:")
          );
        })
      )
      .toBe(true);

    // 2b. Switch to Podcast Otomatis Siap Dengar and verify auto-prepared episode & zero overflow
    await screen.getByTestId("podcast-tab-auto").tap();
    await screen.getByTestId("podcast-auto-panel").waitFor();
    await screen.getByTestId("podcast-play-pause-btn").waitFor();
    await expect
      .poll(async () =>
        browser.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth + 1
        )
      )
      .toBe(true);
    await app.screenshot("podcast-auto-ready");

    // 3. Navigate to Makima AI Studio and verify True Full-Screen character toggle
    const isMobile = await browser.evaluate(() => window.innerWidth < 768);
    if (isMobile) {
      await screen
        .getByTestId("mobile-bottom-nav")
        .getByRole("button", "Makima")
        .tap();
    } else {
      await screen.getByTestId("nav-ai-studio-btn").tap();
    }

    await screen.getByTestId("studio-fullscreen-btn").waitFor();
    await screen.getByTestId("studio-fullscreen-btn").tap();
    await expect
      .poll(async () =>
        browser.evaluate(() => {
          const el = document.querySelector(
            '[data-testid="ai-studio-character-stage"]'
          );
          return el?.getAttribute("data-fullscreen") === "true";
        })
      )
      .toBe(true);
    await app.screenshot("makima-studio-fullscreen");

    // Exit full-screen cleanly & assert 0 horizontal overflow
    await screen.getByTestId("studio-fullscreen-btn").tap();
    await expect
      .poll(async () =>
        browser.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth + 1
        )
      )
      .toBe(true);

    // 4. Verify ALL 5 Suara Makima options in Settings Studio are clickable & switch aria-pressed accurately
    if (isMobile) {
      await screen.getByTestId("topbar-more-btn").tap();
      await screen
        .getByTestId("topbar-more-menu")
        .getByRole("button", "Pengaturan")
        .tap();
    } else {
      await screen.getByTestId("sidebar-settings-btn").tap();
    }
    await screen.getByRole("tab", "Makima & Suara").tap();
    // Regression check: all visible range sliders in Settings Studio have an accessible aria-label
    const unlabeledSliders = await browser.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLInputElement>('input[type="range"]')).filter(
        (el) => !el.getAttribute("aria-label") && !el.getAttribute("aria-labelledby")
      ).length
    );
    expect(unlabeledSliders).toBe(0);
    for (const voiceLabel of [
      "Gadis · Indonesia",
      "Yasmin · Lembut",
      "Gemini TTS · Leda",
      "Browser · Offline",
      "Bisu",
    ]) {
      const btn = screen.getByRole("button", voiceLabel);
      await btn.tap();
      await expect
        .poll(async () =>
          browser.evaluate((lbl: string) => {
            const btns = Array.from(document.querySelectorAll("button"));
            const match = btns.find((b) => (b.textContent || "").trim() === lbl);
            return match?.getAttribute("aria-pressed") === "true";
          }, voiceLabel)
        )
        .toBe(true);
    }
    await screen.getByLabel("Tutup Pengaturan").tap();

    // 5. Verify multiple-choice Quiz options (A/B/C/D) visibly highlight & enable Periksa Jawaban
    if (isMobile) {
      await screen
        .getByTestId("mobile-bottom-nav")
        .getByRole("button", "Belajar")
        .tap();
    } else {
      await screen.getByTestId("nav-belajar-btn").tap();
    }
    await screen.getByTestId("belajar-tab-quiz").tap();
    await screen.getByTestId("quiz-presets-grid").waitFor();
    await screen.getByTestId("quiz-quick-type-pilihan_ganda").tap();
    await screen.getByTestId("quiz-preset-warmup").tap();
    await screen.getByTestId("quiz-option-0").waitFor();

    const beforeBg = await browser.evaluate(() => {
      const el = document.querySelector('[data-testid="quiz-option-0"]');
      return el ? getComputedStyle(el).backgroundColor : "";
    });
    await screen.getByTestId("quiz-option-0").tap();
    await expect
      .poll(async () =>
        browser.evaluate((prevBg: string) => {
          const el = document.querySelector('[data-testid="quiz-option-0"]');
          const submit = document.querySelector<HTMLButtonElement>(
            '[data-testid="quiz-submit-choice-btn"]'
          );
          if (!el || !submit) return false;
          const nowBg = getComputedStyle(el).backgroundColor;
          return (
            el.getAttribute("aria-pressed") === "true" &&
            nowBg !== prevBg &&
            !submit.disabled
          );
        }, beforeBg)
      )
      .toBe(true);
  });
});
