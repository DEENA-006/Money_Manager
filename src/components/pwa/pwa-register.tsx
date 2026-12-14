"use client";

import * as React from "react";
import { initInstallPromptListeners } from "@/lib/pwa/install-prompt";

const ROUTES_TO_WARM = [
  "/",
  "/add",
  "/today",
  "/history",
  "/settings",
  "/install",
  "/recurring",
  "/categories",
];

export function PwaRegister() {
  React.useEffect(() => {
    const cleanupInstallListeners = initInstallPromptListeners();

    if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
      return cleanupInstallListeners;
    }

    let cancelled = false;

    const warmVisitedShell = (registration: ServiceWorkerRegistration) => {
      if (cancelled || !navigator.onLine) return;
      const pathname = window.location.pathname;
      if (pathname.startsWith("/login") || pathname.startsWith("/auth/")) {
        return;
      }
      try {
        if (window.sessionStorage.getItem("mm_sw_warmed") === "1") return;
      } catch {
        // Ignore storage restrictions
      }
      const target =
        navigator.serviceWorker.controller ??
        registration.active ??
        registration.waiting;
      if (!target) return;
      try {
        window.sessionStorage.setItem("mm_sw_warmed", "1");
      } catch {
        // Ignore storage restrictions
      }
      target.postMessage({
        type: "CACHE_ROUTES",
        routes: Array.from(new Set([pathname, ...ROUTES_TO_WARM])),
      });
    };

    let registerTimer: number | null = null;
    const startRegistration = () => {
      if (cancelled) return;
      navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .then((registration) => {
          if (cancelled) return;
          if (registration.active) {
            warmVisitedShell(registration);
          } else if (registration.installing) {
            registration.installing.addEventListener("statechange", () => {
              if (registration.active) {
                warmVisitedShell(registration);
              }
            });
          }
        })
        .catch(() => {
          // Registration errors are non-fatal in unsupported/private contexts
        });
    };

    // Delay registration briefly so first-screen hydration runs cleanly before SW install.
    registerTimer = window.setTimeout(startRegistration, 400);

    return () => {
      cancelled = true;
      if (registerTimer !== null) window.clearTimeout(registerTimer);
      cleanupInstallListeners();
    };
  }, []);

  return null;
}
