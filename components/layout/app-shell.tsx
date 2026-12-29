'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bookmark,
  Compass,
  FileText,
  FolderLock,
  Globe,
  LayoutDashboard,
  Link2,
  Loader2,
  LogOut,
  Menu,
  Moon,
  RefreshCw,
  Search,
  Settings,
  Sun,
  Upload,
  User,
  FileUp,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../providers/auth-provider';
import { useTheme } from '../providers/theme-provider';
import { setAuthPersistence, signInWithGoogle } from '../../src/lib/firebase';
import { formatBytes } from '../../src/lib/format';
import { Button } from '../ui/button';
import { cn } from '@/lib/utils';

const WORKSPACE_LINKS = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/open', label: 'Quick Open', icon: FileText },
  { href: '/search', label: 'Search PDFs', icon: Search },
  { href: '/download', label: 'Link Download', icon: Link2 },
  { href: '/vault', label: 'My Library', icon: FolderLock },
  { href: '/uploads', label: 'My Uploads', icon: FileUp },
  { href: '/favorites', label: 'Favorites', icon: Bookmark },
  { href: '/upload', label: 'Upload Note', icon: Upload },
  { href: '/explore', label: 'Explore Public', icon: Compass },
];

const ACCOUNT_LINKS = [
  { href: '/profile', label: 'Profile', icon: User },
  { href: '/settings', label: 'Settings', icon: Settings },
];

export function AppShell({
  title,
  breadcrumb,
  actions,
  children,
  requireAuth = true,
}: {
  title: string;
  breadcrumb?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  requireAuth?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    firebaseUser,
    appUser,
    profile,
    loading,
    authError,
    refreshProfile,
    retryAuth,
    signOutUser,
  } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [inlineSigningIn, setInlineSigningIn] = useState(false);
  const [retrying, setRetrying] = useState(false);

  // Lock background scroll completely when the mobile navigation drawer is open
  useEffect(() => {
    if (!sidebarOpen) return;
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
      if (e.key === 'Escape') setSidebarOpen(false);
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
  }, [sidebarOpen]);

  const handleSignOut = async () => {
    setSidebarOpen(false);
    await signOutUser();
    router.push('/');
  };

  const handleQuickGoogleSignIn = async () => {
    setInlineSigningIn(true);
    try {
      await setAuthPersistence(true);
      await signInWithGoogle();
      const syncResult = await refreshProfile(true);
      if (syncResult.ok) {
        toast.success('Signed in.');
      } else {
        toast.error(
          syncResult.error ||
            'Signed in, but could not sync your account yet. Please retry.'
        );
      }
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user') {
        toast.info('Sign-in window closed.');
      } else if (code === 'auth/popup-blocked') {
        toast.error('Popup blocked. Allow popups or tap Sign In below.');
      } else {
        toast.error('Could not sign in with Google. Please try the Sign In page.');
      }
    } finally {
      setInlineSigningIn(false);
    }
  };

  const handleRetrySync = async () => {
    setRetrying(true);
    try {
      const res = await retryAuth();
      if (res.ok) {
        toast.success('Account synced.');
      } else if (res.error) {
        toast.error(res.error);
      }
    } finally {
      setRetrying(false);
    }
  };

  const usedPct =
    appUser && appUser.storageQuotaBytes > 0
      ? Math.min(100, Math.round((appUser.storageUsedBytes / appUser.storageQuotaBytes) * 100))
      : 0;

  if (requireAuth && !loading && !appUser) {
    // If Firebase IS signed in but backend sync failed, never falsely say "Sign in required".
    if (firebaseUser) {
      return (
        <div className="min-h-screen flex flex-col bg-[#FAF9F6] dark:bg-[#111110]">
          <header className="border-b border-[#E4E0D8] dark:border-[#2E2D2A] h-16 flex items-center justify-between px-6">
            <Link href="/" className="font-serif text-xl font-semibold text-[#1C1917] dark:text-[#F5F5F4]">
              StudyVault
            </Link>
            <Button asChild size="sm" variant="outline">
              <Link href="/explore">Explore Public PDFs</Link>
            </Button>
          </header>
          <main className="flex-1 flex items-center justify-center px-6 py-20">
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2 }}
              className="max-w-md w-full text-center space-y-5 border border-[#E4E0D8] dark:border-[#2E2D2A] bg-white dark:bg-[#181817] p-8 rounded-xl"
            >
              <h1 className="font-serif text-2xl font-semibold text-[#1C1917] dark:text-[#F5F5F4]">
                Couldn&apos;t load your account
              </h1>
              <p className="text-sm text-[#66615B] dark:text-[#A8A29E] leading-relaxed">
                {authError ||
                  `You are signed in as ${firebaseUser.email || 'your account'}, but StudyVault could not finish syncing your library.`}
              </p>
              <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
                <Button onClick={handleRetrySync} disabled={retrying}>
                  {retrying ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <RefreshCw className="h-4 w-4" />
                  )}
                  Retry
                </Button>
                <Button variant="outline" onClick={handleSignOut}>
                  <LogOut className="h-4 w-4" />
                  Sign out
                </Button>
              </div>
            </motion.div>
          </main>
        </div>
      );
    }

    return (
      <div className="min-h-screen flex flex-col bg-[#FAF9F6] dark:bg-[#111110]">
        <header className="border-b border-[#E4E0D8] dark:border-[#2E2D2A] h-16 flex items-center justify-between px-6">
          <Link href="/" className="font-serif text-xl font-semibold text-[#1C1917] dark:text-[#F5F5F4]">
            StudyVault
          </Link>
          <Button asChild size="sm">
            <Link href="/explore">Explore Public PDFs</Link>
          </Button>
        </header>
        <main className="flex-1 flex items-center justify-center px-6 py-20">
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
            className="max-w-md w-full text-center space-y-5 border border-[#E4E0D8] dark:border-[#2E2D2A] bg-white dark:bg-[#181817] p-8 rounded-xl"
          >
            <h1 className="font-serif text-2xl font-semibold text-[#1C1917] dark:text-[#F5F5F4]">
              Sign in required
            </h1>
            <p className="text-sm text-[#66615B] dark:text-[#A8A29E] leading-relaxed">
              Guest users can browse and download public study PDFs freely. Sign in to access your
              private document vault, uploads, folders, and saved favorites.
            </p>
            <div className="space-y-3 pt-2">
              <Button
                type="button"
                variant="outline"
                className="w-full h-11 font-medium border-[#D6D1C7] hover:bg-[#FAF9F6] dark:border-[#3A3834] dark:hover:bg-[#222220]"
                onClick={handleQuickGoogleSignIn}
                disabled={inlineSigningIn}
              >
                {inlineSigningIn ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Globe className="h-4 w-4 text-[#1E3A8A] dark:text-[#60A5FA]" />
                )}
                <span>Continue with Google</span>
              </Button>
              <div className="flex flex-col sm:flex-row gap-3 justify-center">
                <Button asChild className="flex-1">
                  <Link href={`/login?next=${encodeURIComponent(pathname)}`}>Sign In</Link>
                </Button>
                <Button asChild variant="outline" className="flex-1">
                  <Link href={`/register?next=${encodeURIComponent(pathname)}`}>Create Account</Link>
                </Button>
              </div>
            </div>
          </motion.div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-[#FAF9F6] dark:bg-[#111110]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-[#E4E0D8] bg-white dark:border-[#2E2D2A] dark:bg-[#181817]">
        <div className="h-16 flex items-center px-6 border-b border-[#E4E0D8] dark:border-[#2E2D2A]">
          <Link
            href={appUser ? '/dashboard' : '/'}
            prefetch
            className="font-serif text-xl font-semibold tracking-tight text-[#1C1917] dark:text-[#F5F5F4]"
          >
            StudyVault
          </Link>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-5 space-y-6">
          <div className="space-y-1">
            {WORKSPACE_LINKS.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch
                  className={cn(
                    'flex items-center gap-3 px-3 py-2 rounded-md text-sm font-medium transition-colors duration-150',
                    active
                      ? 'bg-[#F2F0EB] text-[#1E3A8A] dark:bg-[#222220] dark:text-[#60A5FA]'
                      : 'text-[#57534E] hover:bg-[#F2F0EB]/70 hover:text-[#1C1917] dark:text-[#A8A29E] dark:hover:bg-[#222220] dark:hover:text-[#F5F5F4]'
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </div>

          <div className="space-y-1 pt-4 border-t border-[#E4E0D8] dark:border-[#2E2D2A]">
            {ACCOUNT_LINKS.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch
                  className={cn(
                    'flex items-center gap-3 px-3 py-2 rounded-md text-sm font-medium transition-colors duration-150',
                    active
                      ? 'bg-[#F2F0EB] text-[#1E3A8A] dark:bg-[#222220] dark:text-[#60A5FA]'
                      : 'text-[#57534E] hover:bg-[#F2F0EB]/70 hover:text-[#1C1917] dark:text-[#A8A29E] dark:hover:bg-[#222220] dark:hover:text-[#F5F5F4]'
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </div>
        </nav>

        {/* Storage indicator + account footer */}
        {appUser && (
          <div className="border-t border-[#E4E0D8] p-4 space-y-4 dark:border-[#2E2D2A]">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-[#66615B] dark:text-[#A8A29E]">
                <span>Vault storage</span>
                <span className="font-mono tabular-nums">{usedPct}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#F2F0EB] dark:bg-[#2E2D2A] overflow-hidden">
                <div
                  className="h-full bg-[#1E3A8A] dark:bg-[#3B82F6] transition-all duration-300"
                  style={{ width: `${usedPct}%` }}
                />
              </div>
              <p className="text-[11px] font-mono tabular-nums text-[#66615B] dark:text-[#A8A29E]">
                {formatBytes(appUser.storageUsedBytes)} of {formatBytes(appUser.storageQuotaBytes)}
              </p>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E4E0D8] dark:border-[#2E2D2A]">
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-[#1C1917] dark:text-[#F5F5F4]">
                  {profile?.displayName || appUser.email}
                </p>
                <p className="truncate text-[11px] text-[#66615B] dark:text-[#A8A29E]">
                  {appUser.email}
                </p>
              </div>
              <div className="flex items-center shrink-0">
                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-label="Toggle theme"
                  className="h-8 w-8 inline-flex items-center justify-center rounded-md text-[#66615B] hover:bg-[#F2F0EB] transition-colors dark:text-[#A8A29E] dark:hover:bg-[#222220]"
                >
                  {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={handleSignOut}
                  aria-label="Sign out"
                  className="h-8 w-8 inline-flex items-center justify-center rounded-md text-[#66615B] hover:bg-[#F2F0EB] hover:text-[#B91C1C] transition-colors dark:text-[#A8A29E] dark:hover:bg-[#222220]"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        )}
      </aside>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {sidebarOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex overflow-hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              className="fixed inset-0 bg-black/40 touch-none"
              onClick={() => setSidebarOpen(false)}
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 420, damping: 38 }}
              className="relative z-10 h-[100dvh] w-72 max-w-[85vw] flex flex-col bg-white dark:bg-[#181817] border-r border-[#E4E0D8] dark:border-[#2E2D2A]"
            >
              <div className="h-16 shrink-0 flex items-center justify-between px-5 border-b border-[#E4E0D8] dark:border-[#2E2D2A]">
                <Link
                  href={appUser ? '/dashboard' : '/'}
                  onClick={() => setSidebarOpen(false)}
                  className="font-serif text-xl font-semibold text-[#1C1917] dark:text-[#F5F5F4]"
                >
                  StudyVault
                </Link>
                <button
                  type="button"
                  onClick={() => setSidebarOpen(false)}
                  aria-label="Close sidebar"
                  className="h-9 w-9 inline-flex items-center justify-center rounded-md hover:bg-[#F2F0EB] dark:hover:bg-[#222220]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav className="flex-1 overflow-y-auto overscroll-contain px-3 py-4 space-y-1">
                {[...WORKSPACE_LINKS, ...ACCOUNT_LINKS].map((item) => {
                  const Icon = item.icon;
                  const active = pathname === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      prefetch
                      onClick={() => setSidebarOpen(false)}
                      className={cn(
                        'flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors',
                        active
                          ? 'bg-[#F2F0EB] text-[#1E3A8A] dark:bg-[#222220] dark:text-[#60A5FA]'
                          : 'text-[#57534E] dark:text-[#A8A29E]'
                      )}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
                <div className="pt-3 mt-3 border-t border-[#E4E0D8] dark:border-[#2E2D2A] space-y-1">
                  <button
                    type="button"
                    onClick={toggleTheme}
                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium text-[#57534E] dark:text-[#A8A29E]"
                  >
                    {theme === 'dark' ? (
                      <Sun className="h-4 w-4 shrink-0" />
                    ) : (
                      <Moon className="h-4 w-4 shrink-0" />
                    )}
                    <span>{theme === 'dark' ? 'Light theme' : 'Dark theme'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium text-[#B91C1C]"
                  >
                    <LogOut className="h-4 w-4 shrink-0" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </nav>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 flex items-center justify-between gap-4 border-b border-[#E4E0D8] bg-[#FAF9F6]/95 backdrop-blur-sm px-4 sm:px-8 dark:border-[#2E2D2A] dark:bg-[#111110]/95">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open menu"
              className="lg:hidden h-10 w-10 inline-flex items-center justify-center rounded-md hover:bg-[#F2F0EB] transition-colors dark:hover:bg-[#222220]"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              {breadcrumb && (
                <p className="text-[11px] text-[#66615B] dark:text-[#A8A29E] truncate">
                  {breadcrumb}
                </p>
              )}
              <h1 className="text-base sm:text-lg font-semibold text-[#1C1917] dark:text-[#F5F5F4] truncate">
                {title}
              </h1>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">{actions}</div>
        </header>

        <main className="flex-1 px-4 sm:px-8 py-8 max-w-6xl w-full mx-auto">
          {loading && requireAuth ? (
            <div className="space-y-4">
              <div className="h-8 w-48 bg-[#F2F0EB] dark:bg-[#222220] rounded animate-pulse" />
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-48 rounded-lg border border-[#E4E0D8] dark:border-[#2E2D2A] bg-white dark:bg-[#181817] animate-pulse"
                  />
                ))}
              </div>
            </div>
          ) : (
            <motion.div
              key={pathname}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
            >
              {children}
            </motion.div>
          )}
        </main>
      </div>
    </div>
  );
}
