import type { ReactNode } from 'react';
import { clsx } from 'clsx';
import { ClassicTopNav } from './shell/TopNav';
import { ClassicStatBar } from './shell/StatBar';
import { ClassicConsoleBanner } from './shell/ConsoleBanner';
import { BackendBanner } from '@/components/common/BackendBanner';
import { ToastViewport } from '@/components/common/ToastViewport';
import { useUiStore } from '@/stores/ui';

interface ClassicShellProps {
  title?: string;
  children: ReactNode;
}

/**
 * Classic ZoneMinder shell — top nav bar, sub-header stat strip, light
 * content area with table-heavy layouts. Mirrors the legacy PHP UI for
 * operators migrating from the old interface.
 */
export function ClassicShell({ children }: ClassicShellProps) {
  // Navbar Type "Left": the header is a 14rem column (`ClassicTopNav`), so the page starts after it.
  const navLeft = useUiStore((s) => s.classicNavbar === 'left');
  return (
    <div className={clsx('skin-classic classic-theme min-h-screen bg-bg-sunken text-fg', navLeft && 'lg:ps-56')}>
      <ClassicTopNav />
      <ClassicStatBar />
      <ClassicConsoleBanner />
      <BackendBanner />
      {children}
      <ToastViewport />
    </div>
  );
}
