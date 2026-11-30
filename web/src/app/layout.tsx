import type { Metadata } from 'next';
import './globals.css';
import { Providers } from '@/components/Providers';
import { Nav } from '@/components/Nav';

export const metadata: Metadata = {
  title: 'FinCore — Simulated Digital Wallet & Ledger',
  description: 'Educational simulated financial ledger and payments platform',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>
          <Nav />
          <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
        </Providers>
      </body>
    </html>
  );
}
