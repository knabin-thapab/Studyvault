'use client';

import Link from 'next/link';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../providers/theme-provider';

export function SiteFooter() {
  const { theme, toggleTheme } = useTheme();

  return (
    <footer className="mt-auto border-t border-[#E4E0D8] bg-[#F2F0EB]/60 dark:border-[#2E2D2A] dark:bg-[#161615]">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-6 text-sm">
        <div className="flex items-center gap-6">
          <Link
            href="/"
            className="font-serif text-base font-semibold text-[#1C1917] dark:text-[#F5F5F4]"
          >
            StudyVault
          </Link>
          <nav className="flex flex-wrap items-center gap-4 text-xs text-[#66615B] dark:text-[#A8A29E]">
            <Link href="/download" className="hover:text-[#1C1917] dark:hover:text-[#F5F5F4]">
              Link Download
            </Link>
            <Link href="/explore" className="hover:text-[#1C1917] dark:hover:text-[#F5F5F4]">
              Explore
            </Link>
            <Link href="/vault" className="hover:text-[#1C1917] dark:hover:text-[#F5F5F4]">
              Vault
            </Link>
            <Link href="/upload" className="hover:text-[#1C1917] dark:hover:text-[#F5F5F4]">
              Upload
            </Link>
            <Link href="/settings" className="hover:text-[#1C1917] dark:hover:text-[#F5F5F4]">
              Settings
            </Link>
          </nav>
        </div>

        <button
          type="button"
          onClick={toggleTheme}
          className="inline-flex items-center gap-1.5 text-xs text-[#66615B] hover:text-[#1C1917] dark:text-[#A8A29E] dark:hover:text-[#F5F5F4]"
        >
          {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
        </button>
      </div>
    </footer>
  );
}
