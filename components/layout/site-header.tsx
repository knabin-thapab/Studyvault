'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Menu, X } from 'lucide-react';
import { useAuth } from '../providers/auth-provider';
import { Button } from '../ui/button';

export function SiteHeader() {
  const { appUser, loading } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  // Lock background page scroll completely while mobile navbar is open
  useEffect(() => {
    if (!mobileOpen) return;
    const scrollY = window.scrollY;
    const prevBodyStyle = {
      overflow: document.body.style.overflow,
      position: document.body.style.position,
      top: document.body.style.top,
      left: document.body.style.left,
      right: document.body.style.right,
      width: document.body.style.width,
    };
    const prevHtmlOverflow = document.documentElement.style.overflow;

    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    document.body.style.position = 'fixed';
    document.body.style.top = `-${scrollY}px`;
    document.body.style.left = '0';
    document.body.style.right = '0';
    document.body.style.width = '100%';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyStyle.overflow;
      document.body.style.position = prevBodyStyle.position;
      document.body.style.top = prevBodyStyle.top;
      document.body.style.left = prevBodyStyle.left;
      document.body.style.right = prevBodyStyle.right;
      document.body.style.width = prevBodyStyle.width;
      window.scrollTo(0, scrollY);
    };
  }, [mobileOpen]);

  return (
    <header className="sticky top-0 z-40 w-full border-b border-[#E4E0D8] bg-[#FAF9F6]/95 backdrop-blur-sm dark:border-[#2E2D2A] dark:bg-[#111110]/95">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-6">
        {/* Zone 1: Single-line Brand wordmark */}
        <Link
          href={appUser ? '/dashboard' : '/'}
          className="font-serif text-xl font-semibold tracking-tight text-[#1C1917] dark:text-[#F5F5F4] whitespace-nowrap shrink-0"
        >
          StudyVault
        </Link>

        {/* Zone 2: 4–5 concise single-line text links */}
        <nav
          aria-label="Primary"
          className="hidden md:flex items-center gap-6 text-sm font-medium text-[#57534E] dark:text-[#A8A29E]"
        >
          <Link
            href="/explore"
            prefetch
            className="hover:text-[#1C1917] dark:hover:text-[#F5F5F4] transition-colors whitespace-nowrap shrink-0"
          >
            Explore
          </Link>
          <Link
            href="/search"
            prefetch
            className="hover:text-[#1C1917] dark:hover:text-[#F5F5F4] transition-colors whitespace-nowrap shrink-0"
          >
            Search
          </Link>
          <Link
            href="/open"
            prefetch
            className="hover:text-[#1C1917] dark:hover:text-[#F5F5F4] transition-colors whitespace-nowrap shrink-0"
          >
            Open PDF
          </Link>
          <Link
            href="/download"
            prefetch
            className="hover:text-[#1C1917] dark:hover:text-[#F5F5F4] transition-colors whitespace-nowrap shrink-0"
          >
            Paste Link
          </Link>
          <Link
            href="/vault"
            prefetch
            className="hover:text-[#1C1917] dark:hover:text-[#F5F5F4] transition-colors whitespace-nowrap shrink-0"
          >
            Vault
          </Link>
          <Link
            href="/upload"
            prefetch
            className="hover:text-[#1C1917] dark:hover:text-[#F5F5F4] transition-colors whitespace-nowrap shrink-0"
          >
            Upload
          </Link>
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center gap-2 shrink-0">
          {loading ? (
            <div className="hidden md:block h-9 w-20 rounded-md bg-[#E9E6DF] dark:bg-[#222220] animate-pulse" />
          ) : (
            <Button asChild size="sm" className="hidden md:inline-flex">
              <Link href={appUser ? '/dashboard' : '/login'} prefetch>
                {appUser ? 'Dashboard' : 'Sign In'}
              </Link>
            </Button>
          )}
          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            className="inline-flex md:hidden h-10 w-10 items-center justify-center rounded-md text-[#1C1917] dark:text-[#F5F5F4] hover:bg-[#F2F0EB] dark:hover:bg-[#222220]"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      <AnimatePresence>
        {mobileOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={() => setMobileOpen(false)}
              className="md:hidden fixed inset-x-0 top-16 bottom-0 z-30 bg-black/35 touch-none"
            />
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="md:hidden relative z-40 border-t border-[#E4E0D8] bg-[#FAF9F6] px-6 py-4 shadow-lg max-h-[calc(100dvh-4rem)] overflow-y-auto overscroll-contain dark:border-[#2E2D2A] dark:bg-[#111110]"
            >
              <nav className="flex flex-col gap-3 text-sm font-medium text-[#44403C] dark:text-[#D6D3D1]">
                {appUser && (
                  <Link href="/dashboard" onClick={() => setMobileOpen(false)} className="py-1 text-[#1E3A8A] dark:text-[#60A5FA]">
                    Dashboard
                  </Link>
                )}
                <Link href="/open" onClick={() => setMobileOpen(false)} className="py-1">
                  Quick Open PDF
                </Link>
                <Link href="/search" onClick={() => setMobileOpen(false)} className="py-1">
                  Search PDFs
                </Link>
                <Link href="/download" onClick={() => setMobileOpen(false)} className="py-1">
                  Link Download
                </Link>
                <Link href="/explore" onClick={() => setMobileOpen(false)} className="py-1">
                  Explore Public
                </Link>
                <Link href="/vault" onClick={() => setMobileOpen(false)} className="py-1">
                  Vault
                </Link>
                <Link href="/upload" onClick={() => setMobileOpen(false)} className="py-1">
                  Upload
                </Link>
                <div className="pt-2 border-t border-[#E4E0D8] dark:border-[#2E2D2A]">
                  <Button asChild className="w-full" size="sm">
                    <Link href={appUser ? '/dashboard' : '/login'} onClick={() => setMobileOpen(false)}>
                      {appUser ? 'Go to Dashboard' : 'Sign In'}
                    </Link>
                  </Button>
                </div>
              </nav>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </header>
  );
}
