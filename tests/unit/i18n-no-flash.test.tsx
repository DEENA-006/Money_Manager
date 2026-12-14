// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import fs from "node:fs";
import path from "node:path";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import en from "@/messages/en.json";
import ta from "@/messages/ta.json";
import hi from "@/messages/hi.json";
import { I18nProvider, useI18n } from "@/components/providers/i18n-provider";
import {
  hasLoadedClientLocale,
  registerClientMessages,
  resetClientLocaleCache,
  type Messages,
} from "@/lib/i18n/client";
import { GET as getLocaleRoute } from "@/app/api/i18n/[locale]/route";

function Probe() {
  const { locale, t, setLocale } = useI18n();
  return (
    <div>
      <span data-testid="probe-locale">{locale}</span>
      <span data-testid="probe-dashboard">{t("nav.dashboard")}</span>
      <span data-testid="probe-signin">{t("auth.signInButton")}</span>
      <button type="button" onClick={() => setLocale("ta")}>
        switch-ta
      </button>
      <button type="button" onClick={() => setLocale("hi")}>
        switch-hi
      </button>
    </div>
  );
}

describe("Localized SSR + Preload without English flash", () => {
  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    document.cookie = "mm_locale=; path=/; max-age=0";
    document.documentElement.removeAttribute("data-locale-pending");
    delete (window as Window & { __mmLocalePreload?: unknown }).__mmLocalePreload;
    // Restore global Vitest test dictionaries for downstream suites
    registerClientMessages("ta", ta as Messages);
    registerClientMessages("hi", hi as Messages);
  });

  it("renders Tamil and Hindi on the first synchronous pass when initialMessages are passed (no English flash)", () => {
    resetClientLocaleCache();

    const taHtml = renderToString(
      <I18nProvider initialLocale="ta" initialMessages={ta as Messages}>
        <Probe />
      </I18nProvider>
    );
    expect(taHtml).toContain(ta.nav.dashboard);
    expect(taHtml).toContain(ta.auth.signInButton);
    expect(taHtml).not.toContain(en.nav.dashboard);
    expect(taHtml).not.toContain(en.auth.signInButton);

    resetClientLocaleCache();
    render(
      <I18nProvider initialLocale="hi" initialMessages={hi as Messages}>
        <Probe />
      </I18nProvider>
    );
    expect(screen.getByTestId("probe-locale")).toHaveTextContent("hi");
    expect(screen.getByTestId("probe-dashboard")).toHaveTextContent(hi.nav.dashboard);
    expect(screen.getByTestId("probe-signin")).toHaveTextContent(hi.auth.signInButton);
    expect(screen.getByTestId("probe-dashboard")).not.toHaveTextContent(
      en.nav.dashboard
    );
  });

  it("adopts early <head> preload promise for saved localStorage locale and clears data-locale-pending after commit", async () => {
    resetClientLocaleCache();
    expect(hasLoadedClientLocale("ta")).toBe(false);

    window.localStorage.setItem("mm_locale", "ta");
    document.documentElement.setAttribute("data-locale-pending", "ta");
    (
      window as Window & {
        __mmLocalePreload?: { locale: string; promise: Promise<Messages | null> };
      }
    ).__mmLocalePreload = {
      locale: "ta",
      promise: Promise.resolve(ta as Messages),
    };

    render(
      <I18nProvider initialLocale="en">
        <Probe />
      </I18nProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId("probe-dashboard")).toHaveTextContent(ta.nav.dashboard);
    });
    expect(document.documentElement.hasAttribute("data-locale-pending")).toBe(false);
    expect(document.cookie).toContain("mm_locale=ta");
  });

  it("syncs mm_locale cookie on setLocale and keeps non-English JSONs out of static client boot", async () => {
    const clientSource = fs.readFileSync(
      path.resolve(process.cwd(), "src/lib/i18n/client.ts"),
      "utf8"
    );
    expect(clientSource).toMatch(/import en from/);
    expect(clientSource).not.toMatch(/^import\s+(ta|hi)\s+from/m);

    render(
      <I18nProvider initialLocale="en">
        <Probe />
      </I18nProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: "switch-hi" }));
    await waitFor(() => {
      expect(screen.getByTestId("probe-locale")).toHaveTextContent("hi");
      expect(screen.getByTestId("probe-signin")).toHaveTextContent(
        hi.auth.signInButton
      );
    });
    expect(window.localStorage.getItem("mm_locale")).toBe("hi");
    expect(document.cookie).toContain("mm_locale=hi");
  });

  it("serves locale JSON from /api/i18n/[locale] and rejects unsupported locales", async () => {
    const taRes = await getLocaleRoute(new Request("http://localhost/api/i18n/ta"), {
      params: Promise.resolve({ locale: "ta" }),
    });
    expect(taRes.status).toBe(200);
    const taJson = (await taRes.json()) as typeof ta;
    expect(taJson.nav.dashboard).toBe(ta.nav.dashboard);

    const hiRes = await getLocaleRoute(new Request("http://localhost/api/i18n/hi"), {
      params: Promise.resolve({ locale: "hi" }),
    });
    expect(hiRes.status).toBe(200);
    const hiJson = (await hiRes.json()) as typeof hi;
    expect(hiJson.auth.signInButton).toBe(hi.auth.signInButton);

    const badRes = await getLocaleRoute(new Request("http://localhost/api/i18n/fr"), {
      params: Promise.resolve({ locale: "fr" }),
    });
    expect(badRes.status).toBe(404);
  });
});
