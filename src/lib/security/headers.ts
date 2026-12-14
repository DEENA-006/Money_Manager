export interface SecurityHeaderEntry {
  key: string;
  value: string;
}

/**
 * Resolves the configured Supabase HTTPS + WebSocket origins for CSP `connect-src`
 * without ever referencing or bundling server secrets.
 */
function getSupabaseOriginsForCsp(): string[] {
  const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const origins = new Set<string>(["https://*.supabase.co", "wss://*.supabase.co"]);
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      origins.add(parsed.origin);
      const wsProto = parsed.protocol === "http:" ? "ws:" : "wss:";
      origins.add(`${wsProto}//${parsed.host}`);
    } catch {
      // Ignore invalid local placeholder URL
    }
  }
  return Array.from(origins);
}

/**
 * Builds hardened browser security headers tuned for Next.js App Router,
 * Supabase REST/Storage/Realtime, Web Push, Recharts SVG, Voice SpeechRecognition,
 * local `/fonts/*.ttf` PDF generation, and the offline Service Worker.
 */
export function buildSecurityHeaders(options?: {
  isProduction?: boolean;
}): SecurityHeaderEntry[] {
  const isProd = options?.isProduction ?? process.env.NODE_ENV === "production";
  const connectSources = [
    "'self'",
    ...getSupabaseOriginsForCsp(),
    ...(!isProd ? ["ws://localhost:*", "ws://127.0.0.1:*", "wss://localhost:*"] : []),
  ].join(" ");

  // Next.js hydration & runtime dev chunks require 'unsafe-inline' (and 'unsafe-eval' in dev only);
  // strict nonce-based CSP is tracked for user decision as it disables static route optimization.
  const scriptSrc = isProd
    ? "script-src 'self' 'unsafe-inline'"
    : "script-src 'self' 'unsafe-inline' 'unsafe-eval'";

  const cspDirectives = [
    "default-src 'self'",
    "base-uri 'none'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    `connect-src ${connectSources}`,
    "worker-src 'self'",
    "manifest-src 'self'",
  ];

  const headers: SecurityHeaderEntry[] = [
    { key: "Content-Security-Policy", value: cspDirectives.join("; ") },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(self), geolocation=(), payment=(), usb=()",
    },
  ];

  if (isProd) {
    headers.push({
      key: "Strict-Transport-Security",
      value: "max-age=31536000; includeSubDomains",
    });
  }

  return headers;
}
