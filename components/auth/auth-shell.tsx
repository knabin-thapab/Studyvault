'use client';

import Link from 'next/link';
import { BookOpen, FolderLock, Highlighter, Link2 } from 'lucide-react';
import { SiteHeader } from '../layout/site-header';

export function AuthShell({
  mode,
  nextPath,
  children,
}: {
  mode: 'login' | 'register';
  nextPath?: string;
  children: React.ReactNode;
}) {
  const qs = nextPath && nextPath !== '/dashboard' ? `?next=${encodeURIComponent(nextPath)}` : '';

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF9F6] dark:bg-[#111110]">
      <SiteHeader />

      <main className="flex-1 mx-auto flex w-full max-w-6xl items-center px-6 py-10 lg:py-14">
        <div className="grid w-full grid-cols-1 overflow-hidden rounded-2xl border border-[#E4E0D8] bg-white shadow-sm lg:grid-cols-12 dark:border-[#2E2D2A] dark:bg-[#181817]">
          {/* Editorial Left Panel */}
          <div className="relative hidden lg:flex lg:col-span-5 flex-col justify-between overflow-hidden bg-[#1C1917] p-10 text-[#F5F5F4]">
            <img
              src="/images/hero_library_desk.jpg"
              alt="Study desk with notebooks and printed lecture notes"
              referrerPolicy="no-referrer"
              className="absolute inset-0 h-full w-full object-cover opacity-35"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#111110]/95 via-[#1C1917]/65 to-[#1C1917]/40" />

            <div className="relative z-10 flex items-center gap-2 font-serif text-lg font-semibold">
              <BookOpen className="h-5 w-5 text-[#93C5FD]" />
              <span>StudyVault</span>
            </div>

            <div className="relative z-10 space-y-6">
              <h2 className="font-serif text-3xl font-semibold leading-tight text-balance">
                Your notes, highlights, and PDF links — synced everywhere.
              </h2>

              <ul className="space-y-3.5 text-sm text-[#E7E5E4]">
                <li className="flex items-start gap-3">
                  <Highlighter className="mt-0.5 h-4 w-4 shrink-0 text-[#FDE047]" />
                  <span>Highlight text and pin sticky notes right inside every PDF.</span>
                </li>
                <li className="flex items-start gap-3">
                  <FolderLock className="mt-0.5 h-4 w-4 shrink-0 text-[#93C5FD]" />
                  <span>Keep private coursework in folders with revocable share links.</span>
                </li>
                <li className="flex items-start gap-3">
                  <Link2 className="mt-0.5 h-4 w-4 shrink-0 text-[#86EFAC]" />
                  <span>Save PDFs directly from public Chrome, Drive, GitHub, and arXiv links.</span>
                </li>
              </ul>
            </div>

            <p className="relative z-10 text-xs text-[#A8A29E]">
              200 MB free private vault per account
            </p>
          </div>

          {/* Right Form Panel */}
          <div className="flex flex-col justify-center p-6 sm:p-10 lg:col-span-7 lg:p-12">
            <div className="mx-auto w-full max-w-md space-y-6">
              {/* Segmented Sign In / Create Account Switcher */}
              <div className="grid grid-cols-2 rounded-lg bg-[#F2F0EB] p-1 text-sm font-medium dark:bg-[#222220]">
                <Link
                  href={`/login${qs}`}
                  className={`rounded-md py-2 text-center transition-colors ${
                    mode === 'login'
                      ? 'bg-white text-[#1C1917] shadow-sm dark:bg-[#181817] dark:text-[#F5F5F4]'
                      : 'text-[#57534E] hover:text-[#1C1917] dark:text-[#A8A29E]'
                  }`}
                >
                  Sign in
                </Link>
                <Link
                  href={`/register${qs}`}
                  className={`rounded-md py-2 text-center transition-colors ${
                    mode === 'register'
                      ? 'bg-white text-[#1C1917] shadow-sm dark:bg-[#181817] dark:text-[#F5F5F4]'
                      : 'text-[#57534E] hover:text-[#1C1917] dark:text-[#A8A29E]'
                  }`}
                >
                  Create account
                </Link>
              </div>

              {children}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
