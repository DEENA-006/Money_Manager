// @vitest-environment jsdom
import "fake-indexeddb/auto";
import "@testing-library/jest-dom/vitest";
import fs from "node:fs";
import path from "node:path";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import enMessages from "@/messages/en.json";
import taMessages from "@/messages/ta.json";
import hiMessages from "@/messages/hi.json";
import { I18nProvider } from "@/components/providers/i18n-provider";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { HelpGuideClient } from "@/components/help/help-guide-client";
import PrivacyPage from "@/app/privacy/page";
import TermsPage from "@/app/terms/page";

vi.mock("next/navigation", () => ({
  usePathname: () => "/help",
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
}));

function hexToLinear(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function luminance(hex: string): number {
  const clean = hex.replace("#", "");
  const r = hexToLinear(Number.parseInt(clean.slice(0, 2), 16));
  const g = hexToLinear(Number.parseInt(clean.slice(2, 4), 16));
  const b = hexToLinear(Number.parseInt(clean.slice(4, 6), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = luminance(hexA);
  const l2 = luminance(hexB);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function flattenKeys(
  obj: Record<string, unknown>,
  prefix = ""
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      Object.assign(out, flattenKeys(v as Record<string, unknown>, next));
    } else {
      out[next] = String(v ?? "");
    }
  }
  return out;
}

describe("Phase 9B — Accessibility Tokens, Legal/Help Docs & Offline Shell", () => {
  beforeEach(() => {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  afterEach(() => {
    cleanup();
    window.localStorage.clear();
  });

  it("enforces WCAG AA UI & text contrast for updated Green and Gold theme tokens", () => {
    // Fixed Phase 9B tokens from globals.css
    expect(contrastRatio("#B37400", "#FFFFFF")).toBeGreaterThanOrEqual(3.0); // greenLight --warning-bar / --chart-2
    expect(contrastRatio("#9A7008", "#FFFFFF")).toBeGreaterThanOrEqual(3.0); // goldLight --warning-bar
    expect(contrastRatio("#786C4E", "#15130E")).toBeGreaterThanOrEqual(3.0); // goldDark --input on card
    expect(contrastRatio("#786C4E", "#0B0A08")).toBeGreaterThanOrEqual(3.0); // goldDark --input on bg

    const cssText = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/globals.css"),
      "utf8"
    );
    expect(cssText).toContain("--warning-bar: #b37400");
    expect(cssText).toContain("--warning-bar: #9a7008");
    expect(cssText).toContain("--input: #786c4e");
    expect(cssText).toContain("scroll-padding-top: 5rem");
    expect(cssText).toContain(":focus-visible");
    expect(cssText).toContain("--font-noto-devanagari");
    expect(cssText).toContain("--font-noto-tamil");

    const layoutText = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/layout.tsx"),
      "utf8"
    );
    expect(layoutText).toContain("Noto_Sans_Devanagari");
    expect(layoutText).toContain('"text-scale": "scale"');
  });

  it("maintains full EN/TA/HI translation parity and zero AI wording across locales and docs", () => {
    const enFlat = flattenKeys(enMessages);
    const taFlat = flattenKeys(taMessages);
    const hiFlat = flattenKeys(hiMessages);

    expect(Object.keys(taFlat).sort()).toEqual(Object.keys(enFlat).sort());
    expect(Object.keys(hiFlat).sort()).toEqual(Object.keys(enFlat).sort());

    const bannedAiPattern =
      /\b(ai assistant|openai|anthropic|gemini api|artificial intelligence|llm)\b/i;

    for (const [k, v] of Object.entries(enFlat)) {
      expect(v.trim().length, `Empty EN string for ${k}`).toBeGreaterThan(0);
      expect(taFlat[k]?.trim().length, `Empty TA string for ${k}`).toBeGreaterThan(0);
      expect(hiFlat[k]?.trim().length, `Empty HI string for ${k}`).toBeGreaterThan(0);
      expect(v, `AI wording in EN ${k}`).not.toMatch(bannedAiPattern);
      expect(taFlat[k], `AI wording in TA ${k}`).not.toMatch(bannedAiPattern);
      expect(hiFlat[k], `AI wording in HI ${k}`).not.toMatch(bannedAiPattern);
    }

    const docsToCheck = [
      "README.md",
      ".env.example",
      "docs/MANUAL_TEST_CHECKLIST.md",
      "docs/LAUNCH_CHECKLIST.md",
    ];
    for (const rel of docsToCheck) {
      const content = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
      expect(content, `Unexpected AI mention in ${rel}`).not.toMatch(
        /\b(OPENAI_API_KEY|GEMINI_API_KEY|ANTHROPIC_API_KEY|AI Assistant)\b/i
      );
    }
  });

  it("renders /help, /privacy, and /terms completely across English, Tamil, and Hindi with draft legal notice", () => {
    for (const locale of ["en", "ta", "hi"] as const) {
      window.localStorage.setItem("mm_locale", locale);

      const { unmount: unmountHelp } = render(
        <I18nProvider initialLocale={locale}>
          <ThemeProvider>
            <HelpGuideClient />
          </ThemeProvider>
        </I18nProvider>
      );
      const helpTitles = {
        en: enMessages.help.title,
        ta: taMessages.help.title,
        hi: hiMessages.help.title,
      };
      expect(
        screen.getByRole("heading", { name: helpTitles[locale] })
      ).toBeInTheDocument();
      if (locale === "ta") {
        expect(helpTitles[locale]).toMatch(/[\u0B80-\u0BFF]/);
      } else if (locale === "hi") {
        expect(helpTitles[locale]).toMatch(/[\u0900-\u097F]/);
      }
      expect(
        screen.getAllByRole("link", { name: /Privacy|தனியுரிமை|गोपनीयता/i }).length
      ).toBeGreaterThan(0);
      unmountHelp();

      const { unmount: unmountPrivacy } = render(
        <I18nProvider initialLocale={locale}>
          <ThemeProvider>
            <PrivacyPage />
          </ThemeProvider>
        </I18nProvider>
      );
      expect(screen.getByText(/Draft|வரைவு|मसौदा/i)).toBeInTheDocument();
      expect(screen.getByText(/2026/)).toBeInTheDocument();
      unmountPrivacy();

      const { unmount: unmountTerms } = render(
        <I18nProvider initialLocale={locale}>
          <ThemeProvider>
            <TermsPage />
          </ThemeProvider>
        </I18nProvider>
      );
      expect(screen.getByText(/Draft|வரைவு|मसौदा/i)).toBeInTheDocument();
      expect(
        screen.getAllByRole("link", { name: /Privacy|தனியுரிமை|गोपनीयता/i }).length
      ).toBeGreaterThan(0);
      unmountTerms();
    }
  });

  it("documents all 7 cron jobs, 14 migrations, and Phase 9B launch/manual checklists", () => {
    const readme = fs.readFileSync(path.resolve(process.cwd(), "README.md"), "utf8");
    const manualChecklist = fs.readFileSync(
      path.resolve(process.cwd(), "docs/MANUAL_TEST_CHECKLIST.md"),
      "utf8"
    );
    const launchChecklist = fs.readFileSync(
      path.resolve(process.cwd(), "docs/LAUNCH_CHECKLIST.md"),
      "utf8"
    );
    const swText = fs.readFileSync(path.resolve(process.cwd(), "public/sw.js"), "utf8");

    const crons = [
      "/api/cron/reminders",
      "/api/cron/recurring",
      "/api/cron/due-reminders",
      "/api/cron/monthly-report",
      "/api/cron/unusual-alerts",
      "/api/cron/weekly-backup",
      "/api/cron/account-deletions",
    ];
    for (const cronPath of crons) {
      expect(readme, `README missing ${cronPath}`).toContain(cronPath);
      expect(launchChecklist, `LAUNCH_CHECKLIST missing ${cronPath}`).toContain(
        cronPath
      );
    }

    expect(readme).toContain("0014_phase9b_indexes.sql");
    expect(manualChecklist).toContain("Asia/Kolkata");
    expect(manualChecklist).toContain("Europe/London");
    expect(manualChecklist).toContain("America/New_York");
    expect(launchChecklist).toContain("Confirm email");
    expect(launchChecklist).toContain("SPF");
    expect(launchChecklist).toContain("DKIM");
    expect(swText).toContain("mm-v3");
    expect(swText).toContain('"/help"');
    expect(swText).toContain('"/terms"');
    expect(swText).toContain("SKIP_WAITING");
  });
});
