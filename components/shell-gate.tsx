'use client';
import { usePathname } from 'next/navigation';
import { ReactNode } from 'react';
import { AppShell } from './app-shell';

/** /login tampil polos; halaman lain berada di dalam shell bergaya Accurate. */
export function ShellGate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (pathname === '/login') return <>{children}</>;
  return <AppShell>{children}</AppShell>;
}
