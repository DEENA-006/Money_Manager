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
    let activeRegistration: ServiceWorkerRegistration | null = null;
    let hadInitialController = Boolean(navigator.serviceWorker.controller);

    const onControllerChange = () => {
      if (!hadInitialController) {
        hadInitialController = true;
        return;
      }
      if (!cancelled) {
        try {
          window.sessionStorage.removeItem("mm_sw_warmed");
        } catch {
          // Ignore storage restrictions
        }
      }
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    const checkForUpdate = () => {
      if (cancelled || !activeRegistration || !navigator.onLine) return;
      void activeRegistration.update().catch(() => {});
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        checkForUpdate();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("online", checkForUpdate);

    const startRegistration = () => {
      if (cancelled) return;
      navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .then((registration) => {
          if (cancelled) return;
          activeRegistration = registration;
          if (registration.waiting) {
            registration.waiting.postMessage({ type: "SKIP_WAITING" });
          }
          registration.addEventListener("updatefound", () => {
            const nextWorker = registration.installing;
            if (!nextWorker) return;
            nextWorker.addEventListener("statechange", () => {
              if (nextWorker.state === "installed" && registration.waiting) {
                registration.waiting.postMessage({ type: "SKIP_WAITING" });
              }
            });
          });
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
      navigator.serviceWorker.removeEventListener(
        "controllerchange",
        onControllerChange
      );
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("online", checkForUpdate);
      cleanupInstallListeners();
    };
  }, []);

  return null;
}
