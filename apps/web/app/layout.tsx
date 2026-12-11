import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { BrowserReports } from '../src/telemetry/browser-reports';
import './globals.css';

// Every page renders per request, so each carries its own Content Security Policy nonce (proxy.ts).
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: { template: '%s · Storyhand', default: 'Storyhand' },
  description: 'Co-create any story you want with a writer.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <BrowserReports />
      </body>
    </html>
  );
}
