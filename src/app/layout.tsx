import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import {
  Inter,
  JetBrains_Mono,
  Noto_Sans_Devanagari,
  Noto_Sans_Tamil,
  Playfair_Display,
} from "next/font/google";
import { APP_CONFIG } from "@/config/app";
import { getMessages, normalizeLocale } from "@/lib/i18n";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { I18nProvider } from "@/components/providers/i18n-provider";
import { PwaRegister } from "@/components/pwa/pwa-register";
import { getAuthenticatedAppContext } from "@/lib/supabase/server-context";
import { AccountStatusProvider } from "@/components/account/account-status-context";
import { AppLockProvider } from "@/components/security/app-lock-context";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const playfair = Playfair_Display({
  subsets: ["latin"],
  weight: ["600", "700"],
  variable: "--font-playfair",
  display: "swap",
});

const notoSansTamil = Noto_Sans_Tamil({
  subsets: ["tamil"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-noto-tamil",
  display: "swap",
});

const notoSansDevanagari = Noto_Sans_Devanagari({
  subsets: ["devanagari"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-noto-devanagari",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: APP_CONFIG.name,
    template: `%s | ${APP_CONFIG.name}`,
  },
  description: "Private, mobile-first personal and household money management PWA.",
  applicationName: APP_CONFIG.name,
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: APP_CONFIG.name,
  },
  other: {
    "text-scale": "scale",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: APP_CONFIG.greenAccentColor },
    { media: "(prefers-color-scheme: dark)", color: APP_CONFIG.themeColorDark },
  ],
};

const THEME_INIT_SCRIPT = `
(function(){
  try {
    var t = localStorage.getItem('mm_theme') || 'light';
    var p = localStorage.getItem('mm_palette') || 'green';
    var s = localStorage.getItem('mm_text_size_fine') || localStorage.getItem('mm_text_size') || 'normal';
    var u = localStorage.getItem('mm_ui_style') || 'rounded';
    var a = localStorage.getItem('mm_animations') || 'full';
    var m = ['full','reduced','off'].indexOf(a) !== -1 ? a : 'full';
    var rm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var resolvedMotion = m === 'off' ? 'off' : (m === 'reduced' || rm ? 'reduced' : 'full');
    var d = t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    var r = document.documentElement;
    r.classList.toggle('dark', d);
    r.style.colorScheme = d ? 'dark' : 'light';
    r.setAttribute('data-palette', p === 'gold' ? 'gold' : 'green');
    r.setAttribute('data-text-size', ['small','normal','large','xl'].indexOf(s) !== -1 ? s : 'normal');
    r.setAttribute('data-ui-style', ['rounded','soft','crisp'].indexOf(u) !== -1 ? u : 'rounded');
    r.setAttribute('data-motion-pref', m);
    r.setAttribute('data-motion', resolvedMotion);
    var l = localStorage.getItem('mm_locale');
    if (l === 'ta' || l === 'hi') {
      document.cookie = 'mm_locale=' + l + '; path=/; max-age=31536000; SameSite=Lax';
      r.lang = l;
      if (r.getAttribute('data-ssr-locale') !== l) {
        r.setAttribute('data-locale-pending', l);
        setTimeout(function(){ r.removeAttribute('data-locale-pending'); }, 1500);
        window.__mmLocalePreload = {
          locale: l,
          promise: fetch('/api/i18n/' + l).then(function(res){ return res.ok ? res.json() : null; }).catch(function(){ return null; })
        };
      }
    } else if (l === 'en') {
      document.cookie = 'mm_locale=en; path=/; max-age=31536000; SameSite=Lax';
      r.lang = 'en';
    }
  } catch(e) {}
})();
`;

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [ctx, cookieStore] = await Promise.all([
    getAuthenticatedAppContext().catch(() => null),
    cookies().catch(() => null),
  ]);
  const cookieLocale = cookieStore?.get("mm_locale")?.value;
  const initialLocale = normalizeLocale(
    cookieLocale ?? ctx?.settings?.language ?? APP_CONFIG.defaultLanguage
  );
  const initialMessages =
    initialLocale === "en" ? undefined : getMessages(initialLocale);
  const lockInitial = {
    appLockEnabled: Boolean(ctx?.settings?.app_lock_enabled),
    biometricEnabled: Boolean(ctx?.settings?.app_lock_biometric_enabled),
    timeoutSeconds: Number(ctx?.settings?.app_lock_timeout_seconds ?? 300),
    initialLocked: Boolean(ctx?.initialAppLocked),
    canResetViaReauth: Boolean(ctx?.canResetPinViaReauth),
  };
  const accountStatusInitial = {
    displayName: ctx?.displayName ?? null,
    avatarUrl: ctx?.avatarUrl ?? null,
    plan: ctx?.plan ?? ("free" as const),
    deletionScheduledFor: ctx?.deletionScheduledFor ?? null,
    isOwner: Boolean(ctx?.isOwner),
  };

  return (
    <html
      lang={initialLocale}
      data-ssr-locale={initialLocale}
      data-palette="green"
      data-text-size="normal"
      data-motion="full"
      data-scroll-behavior="smooth"
      suppressHydrationWarning
      className={`${inter.variable} ${playfair.variable} ${notoSansTamil.variable} ${notoSansDevanagari.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-dvh bg-frame text-foreground antialiased">
        <ThemeProvider initialTheme="light" initialPalette="green">
          <I18nProvider initialLocale={initialLocale} initialMessages={initialMessages}>
            <AccountStatusProvider value={accountStatusInitial}>
              <AppLockProvider value={lockInitial}>
                <PwaRegister />
                {children}
              </AppLockProvider>
            </AccountStatusProvider>
          </I18nProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
