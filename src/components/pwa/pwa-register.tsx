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
      const target =
        navigator.serviceWorker.controller ??
        registration.active ??
        registration.waiting;
      if (!target) return;
      target.postMessage({
        type: "CACHE_ROUTES",
        routes: ROUTES_TO_WARM,
      });
    };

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

    return () => {
      cancelled = true;
      cleanupInstallListeners();
    };
  }, []);

  return null;
}
