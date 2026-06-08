import type { Metadata } from 'next';
import './globals.css';

// Mirrors OpenMAIC's app/layout.tsx (minus theming/i18n/fonts providers).
export const metadata: Metadata = {
  title: 'Mini-MAIC',
  description:
    'A from-scratch learning clone of OpenMAIC: multi-agent orchestration + typed actions + streaming playback.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh">
      <body>{children}</body>
    </html>
  );
}
