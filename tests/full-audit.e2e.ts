import fs from "node:fs";
import path from "node:path";
import { describe, test } from "@e2e-dev/web";
import { expect } from "e2e";

interface AuditIssue {
  screen: string;
  viewport: string;
  theme: string;
  overflowPx: number;
  unlabeledIconButtons: string[];
  tinyTouchTargets: string[];
  clippedHeadings: string[];
  consoleErrors: string[];
  pageErrors: string[];
}

describe("Full Feature Audit", { tags: ["audit"] }, () => {
  test("walks every major feature one-by-one and checks layout, errors, and a11y", async ({
    app,
    screen,
    browser,
  }) => {
    const issues: AuditIssue[] = [];

    await app.open("/");
    const isMobile = await browser.evaluate(() => window.innerWidth < 768);
    const vpLabel = isMobile ? "mobile-390" : "desktop-1280";

    const installErrorHooks = async () => {
      await browser.evaluate(() => {
        const w = window as unknown as {
          __auditErrors?: { console: string[]; page: string[] };
          __auditHooked?: boolean;
        };
        if (w.__auditHooked) return true;
        w.__auditHooked = true;
        w.__auditErrors = { console: [], page: [] };
        const origErr = console.error.bind(console);
        console.error = (...args: unknown[]) => {
          w.__auditErrors?.console.push(args.map(String).join(" "));
          origErr(...args);
        };
        window.addEventListener("error", (ev) => {
          w.__auditErrors?.page.push(ev.message || String(ev.error));
        });
        window.addEventListener("unhandledrejection", (ev) => {
          w.__auditErrors?.page.push(String(ev.reason));
        });
        return true;
      });
    };

    const auditScreen = async (label: string, takeShot = true) => {
      const data = await browser.evaluate(() => {
        const w = window as unknown as {
          __auditErrors?: { console: string[]; page: string[] };
        };
        const theme = document.documentElement.dataset.theme ?? "dark";
        const overflowPx = Math.max(
          0,
          Math.round(document.documentElement.scrollWidth - window.innerWidth)
        );
        const isMob = window.innerWidth < 768;

        const unlabeledIconButtons: string[] = [];
        const tinyTouchTargets: string[] = [];

        const buttons = Array.from(document.querySelectorAll("button"));
        for (const btn of buttons) {
          const rect = btn.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) continue;
          const style = window.getComputedStyle(btn);
          if (style.visibility === "hidden" || style.display === "none") continue;

          const text = (btn.innerText || "").trim();
          const ariaLabel = btn.getAttribute("aria-label") || "";
          const ariaLabelledBy = btn.getAttribute("aria-labelledby") || "";
          const title = btn.getAttribute("title") || "";
          if (!text && !ariaLabel && !ariaLabelledBy && !title) {
            unlabeledIconButtons.push(
              btn.getAttribute("data-testid") ||
                btn.className.slice(0, 60) ||
                "button"
            );
          }
          if (isMob && (rect.width < 28 || rect.height < 28)) {
            const name = text || ariaLabel || btn.getAttribute("data-testid") || "btn";
            tinyTouchTargets.push(
              `${name.slice(0, 32)} (${Math.round(rect.width)}x${Math.round(rect.height)})`
            );
          }
        }

        const clippedHeadings: string[] = [];
        for (const h of Array.from(document.querySelectorAll("h1, h2, h3"))) {
          const rect = h.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) continue;
          if (rect.right > window.innerWidth + 2) {
            clippedHeadings.push(
              `${(h.textContent || "").trim().slice(0, 40)} (right=${Math.round(rect.right)} > ${window.innerWidth})`
            );
          }
        }

        const cErrs = [...(w.__auditErrors?.console ?? [])];
        const pErrs = [...(w.__auditErrors?.page ?? [])];
        if (w.__auditErrors) {
          w.__auditErrors.console = [];
          w.__auditErrors.page = [];
        }

        return {
          theme,
          overflowPx,
          unlabeledIconButtons,
          tinyTouchTargets,
          clippedHeadings,
          consoleErrors: cErrs,
          pageErrors: pErrs,
        };
      });

      if (takeShot) {
        await app.screenshot(`${vpLabel}-${label}`);
      }

      issues.push({
        screen: label,
        viewport: vpLabel,
        ...data,
      });
    };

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

    // 1. Landing Showcase (Dark & Light)
    await installErrorHooks();
    await screen.getByRole("main").waitFor();
    await auditScreen("01-landing-dark");

    await screen
      .getByRole("button", "Ganti tema Deep Navy atau Light Navy")
      .tap();
    await expect
      .poll(async () =>
        browser.evaluate(() => document.documentElement.dataset.theme ?? null)
      )
      .toBe("light");
    await auditScreen("01b-landing-light");

    await screen
      .getByRole("button", "Ganti tema Deep Navy atau Light Navy")
      .tap();

    // 2. Demo Module -> Onboarding -> Peta Konsep
    await screen.getByRole("button", "Coba Modul Demo Instan").tap();
    const onboarding = screen.getByRole(
      "dialog",
      "Apa tujuan belajarmu hari ini?"
    );
    await onboarding.waitFor();
    await auditScreen("02-onboarding-modal");
    await screen.getByRole("button", "Lewati").tap();
    await onboarding.waitFor({ state: "hidden" });

    // 3. Belajar: Peta Konsep
    await screen.getByRole("heading", "Peta Konsep").waitFor();
    await auditScreen("03-belajar-peta");

    // 4. Belajar: Catatan
    await screen.getByTestId("belajar-tab-notes").tap();
    await screen.getByRole("heading", "Catatan").waitFor();
    await auditScreen("04-belajar-catatan");

    // 5. Belajar: Flashcard (Active Recall)
    await screen.getByTestId("belajar-tab-recall").tap();
    await screen.getByRole("heading", "Flashcard").waitFor();
    await auditScreen("05-belajar-flashcard");

    // 6. Belajar: Kuis
    await screen.getByTestId("belajar-tab-quiz").tap();
    await screen.getByRole("heading", "Kuis & Boss").waitFor();
    await auditScreen("06-belajar-kuis");

    // 7. Belajar: Boss Bab
    await screen.getByTestId("belajar-tab-boss").tap();
    await screen.getByRole("heading", "Boss Bab").waitFor();
    await auditScreen("07-belajar-boss");

    // 8. Belajar -> Visible Extra Practice Modes: Podcast, Blurting, Feynman, Mode H-1
    for (const [extraId, heading] of [
      ["podcast", "Podcast"],
      ["blurting", "Blurting"],
      ["feynman", "Feynman Voice & Socratic AI"],
      ["cram", "Mode H-1"],
    ] as const) {
      await screen.getByTestId(`belajar-extra-${extraId}`).tap();
      await screen.getByRole("heading", heading).waitFor();
      await auditScreen(`08-belajar-${extraId}`, !isMobile);
    }

    // 9. Beranda (FocusHome)
    await navTo("nav-beranda-btn", "Beranda");
    await screen.getByTestId("home-rank-card").waitFor();
    await auditScreen("09-beranda-dark");

    // 10. Materi: Unggah & Modul, Sumber, Tempel
    await navTo("nav-materi-btn", "Materi");
    await screen.getByTestId("materi-subtab-upload").waitFor();
    await auditScreen("10a-materi-upload");

    await screen.getByTestId("materi-subtab-source").tap();
    await auditScreen("10b-materi-source", false);

    await screen.getByTestId("materi-subtab-capture").tap();
    await auditScreen("10c-materi-capture", false);

    // 11. Makima AI Studio
    await navTo("nav-ai-studio-btn", "Makima");
    await auditScreen("11-makima-studio");

    // 12. Progres (Study Analytics)
    await navTo("nav-progres-btn", "Progres");
    await auditScreen("12-progres-analytics");

    // 13. Rank Ladder Modal
    await screen.getByTestId("gamification-badges").tap();
    await screen.getByRole("dialog").waitFor();
    await auditScreen("13-rank-ladder", !isMobile);
    await browser.evaluate(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      return true;
    });
    await screen.getByRole("dialog").waitFor({ state: "hidden" });

    // 14. Settings Studio (4 tabs)
    await screen.getByTestId("topbar-more-btn").tap();
    await screen
      .getByTestId("topbar-more-menu")
      .getByRole("button", "Pengaturan")
      .tap();
    await screen.getByRole("dialog").waitFor();
    await auditScreen("14-settings-studio");

    // Write structured audit JSON so we can analyze every single screen thoroughly
    const outDir = path.join(process.cwd(), ".e2e", "audit");
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(
      path.join(outDir, `${vpLabel}.json`),
      JSON.stringify(issues, null, 2),
      "utf8"
    );

    const anyPageErrors = issues.flatMap((i) =>
      i.pageErrors.map((e) => `${i.screen}: ${e}`)
    );
    const anyConsoleErrors = issues.flatMap((i) =>
      i.consoleErrors.map((e) => `${i.screen}: ${e}`)
    );
    const anyOverflow = issues
      .filter((i) => i.overflowPx > 1)
      .map((i) => `${i.screen}: +${i.overflowPx}px`);
    const anyUnlabeled = issues
      .filter((i) => i.unlabeledIconButtons.length > 0)
      .map((i) => `${i.screen}: ${i.unlabeledIconButtons.join(", ")}`);
    const anyClippedHeadings = issues
      .filter((i) => i.clippedHeadings.length > 0)
      .map((i) => `${i.screen}: ${i.clippedHeadings.join(", ")}`);

    expect(anyPageErrors, "Zero uncaught page errors").toEqual([]);
    expect(anyConsoleErrors, "Zero console.error messages").toEqual([]);
    expect(anyOverflow, "Zero horizontal overflow").toEqual([]);
    expect(anyUnlabeled, "Zero unlabeled icon buttons").toEqual([]);
    expect(anyClippedHeadings, "Zero clipped headings").toEqual([]);
    await expect(screen.getByRole("dialog")).toBeVisible();
  });
});
