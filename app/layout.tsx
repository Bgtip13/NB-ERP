import type { Metadata } from 'next';
import { ConvexAuthNextjsServerProvider } from '@convex-dev/auth/nextjs/server';
import './globals.css';
import './accurate.css';
import { ConvexClientProvider } from '@/components/convex-client-provider';
import { ShellGate } from '@/components/shell-gate';

export const metadata: Metadata = { title: 'NB ERP — Business & Accounting', description: 'Platform akuntansi dan operasional bisnis terpadu.' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <ConvexAuthNextjsServerProvider>
      <html lang="id">
        <body>
          <ConvexClientProvider>
            <ShellGate>{children}</ShellGate>
          </ConvexClientProvider>
        </body>
      </html>
    </ConvexAuthNextjsServerProvider>
  );
}
