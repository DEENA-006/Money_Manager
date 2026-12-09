import type { Metadata, Viewport } from "next";
import {
  Inter,
  JetBrains_Mono,
  Noto_Sans_Tamil,
  Playfair_Display,
} from "next/font/google";
import { APP_CONFIG } from "@/config/app";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { I18nProvider } from "@/components/providers/i18n-provider";
import { PwaRegister } from "@/components/pwa/pwa-register";
import { getAuthenticatedAppContext } from "@/lib/supabase/server-context";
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
    var s = localStorage.getItem('mm_text_size') || 'normal';
    var a = localStorage.getItem('mm_animations') || 'full';
    var m = ['full','reduced','off'].indexOf(a) !== -1 ? a : 'full';
    var rm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var resolvedMotion = m === 'off' ? 'off' : (m === 'reduced' || rm ? 'reduced' : 'full');
    var d = t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    var r = document.documentElement;
    r.classList.toggle('dark', d);
    r.style.colorScheme = d ? 'dark' : 'light';
    r.setAttribute('data-palette', p === 'gold' ? 'gold' : 'green');
    r.setAttribute('data-text-size', ['normal','large','xl'].indexOf(s) !== -1 ? s : 'normal');
    r.setAttribute('data-motion-pref', m);
    r.setAttribute('data-motion', resolvedMotion);
  } catch(e) {}
})();
`;

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const ctx = await getAuthenticatedAppContext().catch(() => null);
  const lockInitial = {
    appLockEnabled: Boolean(ctx?.settings?.app_lock_enabled),
    biometricEnabled: Boolean(ctx?.settings?.app_lock_biometric_enabled),
    timeoutSeconds: Number(ctx?.settings?.app_lock_timeout_seconds ?? 300),
    initialLocked: Boolean(ctx?.initialAppLocked),
    canResetViaReauth: Boolean(ctx?.canResetPinViaReauth),
  };

  return (
    <html
      lang="en"
      data-palette="green"
      data-text-size="normal"
      data-motion="full"
      data-scroll-behavior="smooth"
      suppressHydrationWarning
      className={`${inter.variable} ${playfair.variable} ${notoSansTamil.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-dvh bg-frame text-foreground antialiased">
        <ThemeProvider initialTheme="light" initialPalette="green">
          <I18nProvider>
            <AppLockProvider value={lockInitial}>
              <PwaRegister />
              {children}
            </AppLockProvider>
          </I18nProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
