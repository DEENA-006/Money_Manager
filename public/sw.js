/* Money Manager Service Worker (Offline Shell, Visited Routes, Deploy Updates & Web Push) */

const CACHE_VERSION = "mm-v3";
const SHELL_CACHE = `mm-shell-${CACHE_VERSION}`;
const ASSET_CACHE = `mm-assets-${CACHE_VERSION}`;
const PAGE_CACHE = `mm-pages-${CACHE_VERSION}`;
const RSC_CACHE = `mm-rsc-${CACHE_VERSION}`;
const VALID_CACHES = new Set([SHELL_CACHE, ASSET_CACHE, PAGE_CACHE, RSC_CACHE]);

const PRECACHE_SHELL_URLS = [
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icon.svg",
  "/images/dashboard-hero.jpg",
  "/install",
  "/help",
  "/privacy",
  "/terms",
  "/login",
];

function isCacheableResponse(response) {
  return Boolean(
    response && response.ok && !response.redirected && response.type === "basic"
  );
}

function isApiOrAuthPath(pathname) {
  return (
    pathname.startsWith("/api/") ||
    pathname.startsWith("/auth/") ||
    pathname.startsWith("/shared/")
  );
}

function isStaticAssetRequest(url, request) {
  if (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname.startsWith("/images/") ||
    url.pathname.startsWith("/fonts/") ||
    url.pathname === "/icon.svg" ||
    url.pathname === "/manifest.webmanifest"
  ) {
    return true;
  }
  const dest = request.destination;
  return dest === "style" || dest === "script" || dest === "font" || dest === "image";
}

function isRscRequest(url, request) {
  return (
    url.searchParams.has("_rsc") ||
    request.headers.get("RSC") === "1" ||
    request.headers.get("Next-Router-State-Tree") !== null
  );
}

async function cacheUrlsSafely(cacheName, urls) {
  const cache = await caches.open(cacheName);
  await Promise.all(
    urls.map(async (rawUrl) => {
      try {
        const res = await fetch(rawUrl, { credentials: "same-origin" });
        if (isCacheableResponse(res)) {
          await cache.put(rawUrl, res);
        }
      } catch {
        // Ignore transient offline failures during precaching
      }
    })
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    cacheUrlsSafely(SHELL_CACHE, PRECACHE_SHELL_URLS).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("mm-") && !VALID_CACHES.has(key))
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;

  if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }

  if (data.type === "CACHE_ROUTES" && Array.isArray(data.routes)) {
    const safeRoutes = data.routes.filter(
      (route) =>
        typeof route === "string" && route.startsWith("/") && !isApiOrAuthPath(route)
    );
    event.waitUntil(cacheUrlsSafely(PAGE_CACHE, safeRoutes));
  }
});

async function handleDocumentNavigate(request, url) {
  const pageCache = await caches.open(PAGE_CACHE);
  const shellCache = await caches.open(SHELL_CACHE);

  try {
    const networkResponse = await fetch(request);
    if (isCacheableResponse(networkResponse) && !isApiOrAuthPath(url.pathname)) {
      const responseClone = networkResponse.clone();
      await pageCache.put(url.pathname, responseClone);
    }
    return networkResponse;
  } catch {
    const exactMatch =
      (await pageCache.match(request)) ||
      (await pageCache.match(url.pathname)) ||
      (await shellCache.match(url.pathname)) ||
      (await pageCache.match("/")) ||
      (await shellCache.match("/install")) ||
      (await shellCache.match("/login"));

    if (exactMatch) {
      return exactMatch;
    }

    return new Response(
      "<!doctype html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>Money Manager (Offline)</title></head><body style='font-family:system-ui,sans-serif;padding:24px;background:#EEF4EF;color:#112217'><h1>Offline</h1><p>Open a previously visited page or reconnect to sync pending entries.</p></body></html>",
      {
        status: 503,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      }
    );
  }
}

async function handleStaticAsset(request, url) {
  const assetCache = await caches.open(ASSET_CACHE);
  const shellCache = await caches.open(SHELL_CACHE);

  const isHashedNextAsset = url.pathname.startsWith("/_next/static/");
  const cached = (await assetCache.match(request)) || (await shellCache.match(request));
  if (cached && isHashedNextAsset) {
    return cached;
  }

  const fetchPromise = fetch(request)
    .then(async (response) => {
      if (isCacheableResponse(response)) {
        await assetCache.put(request, response.clone());
      }
      return response;
    })
    .catch(() => null);

  if (cached) {
    return cached;
  }

  const networkResponse = await fetchPromise;
  if (networkResponse) {
    return networkResponse;
  }

  return Response.error();
}

async function handleRscRequest(request) {
  const rscCache = await caches.open(RSC_CACHE);
  try {
    const networkResponse = await fetch(request);
    if (isCacheableResponse(networkResponse)) {
      await rscCache.put(request, networkResponse.clone());
    }
    return networkResponse;
  } catch {
    const cached = await rscCache.match(request);
    if (cached) return cached;
    return Response.error();
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isApiOrAuthPath(url.pathname)) return;

  if (request.mode === "navigate") {
    event.respondWith(handleDocumentNavigate(request, url));
    return;
  }

  if (isStaticAssetRequest(url, request)) {
    event.respondWith(handleStaticAsset(request, url));
    return;
  }

  if (isRscRequest(url, request)) {
    event.respondWith(handleRscRequest(request));
  }
});

self.addEventListener("push", (event) => {
  let payload = {
    title: "Money Manager",
    body: "Ready to log today's spending?",
    url: "/add",
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    tag: "mm-reminder",
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === "object") {
        payload = { ...payload, ...parsed };
      }
    } catch {
      const text = event.data.text();
      if (text) {
        payload.body = text;
      }
    }
  }

  const targetUrl =
    typeof payload.url === "string" && payload.url.startsWith("/")
      ? payload.url
      : "/add";

  event.waitUntil(
    self.registration.showNotification(String(payload.title || "Money Manager"), {
      body: String(payload.body || ""),
      icon: payload.icon || "/icons/icon-192.png",
      badge: payload.badge || "/icons/icon-192.png",
      tag: payload.tag || "mm-reminder",
      data: { url: targetUrl },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const rawUrl = event.notification.data?.url;
  const targetPath =
    typeof rawUrl === "string" && rawUrl.startsWith("/") ? rawUrl : "/add";
  const targetAbsoluteUrl = new URL(targetPath, self.location.origin).href;

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then(async (windowClients) => {
        for (const client of windowClients) {
          if (client.url.startsWith(self.location.origin)) {
            if ("navigate" in client) {
              await client.navigate(targetAbsoluteUrl);
            }
            if ("focus" in client) {
              return client.focus();
            }
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetAbsoluteUrl);
        }
        return undefined;
      })
  );
});
