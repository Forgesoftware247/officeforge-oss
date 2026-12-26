import type { Metadata, Viewport } from 'next';
import './globals.css';
// Shared Forge design system (same tokens as Field Oak), loaded after globals.css.
import './theme/tokens.css';
import './theme/skin.generated.css';
import './theme/refresh.css';
import AppNav from '@/components/AppNav';
import ClientErrorCapture from '@/components/ClientErrorCapture';
import { appVersion } from '@/lib/app-release.mjs';
import { clientErrorsEnabled } from '@/lib/client-errors.mjs';
import { THEME_BOOT_SCRIPT, THEME_CHROME, themeMode, themeName } from '@/lib/theme';

// The error-report flag is read per request. Unset does not mount the reporter.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Oak Office',
  description: 'Office system of record — CRM, boards, sequences, and marketing. Demo, fake data only.',
  manifest: '/manifest.json',
  icons: { icon: [{ url: '/icon.svg', type: 'image/svg+xml' }, { url: '/favicon-32.png', sizes: '32x32', type: 'image/png' }, { url: '/favicon-16.png', sizes: '16x16', type: 'image/png' }], apple: [{ url: '/apple-touch-icon.png', sizes: '180x180' }] },
};

export function generateViewport(): Viewport {
  return { themeColor: THEME_CHROME[themeName()], width: 'device-width', initialScale: 1 };
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme={themeName()} data-mode={themeMode()} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} /></head>
      <body>
        <header className="app-header">
          <div>
            <strong>OAK<span>OFFICE</span></strong>
            <small>OFFICE SYSTEM OF RECORD</small>
          </div>
          <span>DEMO · FAKE DATA ONLY</span>
        </header>
        <AppNav />
        <main className="app-main" id="main-content" tabIndex={-1}>
          {clientErrorsEnabled() ? <ClientErrorCapture version={appVersion()}>{children}</ClientErrorCapture> : children}
        </main>
      </body>
    </html>
  );
}
