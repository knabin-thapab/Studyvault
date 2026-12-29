'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { motion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogOut,
  Moon,
  RefreshCw,
  Search,
  ShieldCheck,
  Sun,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { useTheme } from '../../components/providers/theme-provider';
import {
  AdminSecurityPanel,
  type ActiveSessionView,
} from '../../components/admin/admin-security-panel';
import { formatBytes, formatDate } from '../../src/lib/format';

type AdminTab =
  | 'overview'
  | 'users'
  | 'documents'
  | 'reports'
  | 'categories'
  | 'uploads'
  | 'security';

interface AdminIdentity {
  email: string;
  displayName: string;
  source: 'env' | 'database' | 'unclaimed' | 'firebase';
  lastLoginAt?: string | null;
}

interface AdminPayload {
  currentAdmin?: {
    id: number;
    email: string;
    displayName: string;
    source: 'env' | 'database' | 'unclaimed' | 'firebase';
  };
  credentialSource: 'env' | 'database' | 'unclaimed';
  stats: {
    totalUsers: number;
    totalDocuments: number;
    publicDocuments: number;
    privateDocuments: number;
    removedDocuments: number;
    totalStorageBytes: number;
    totalDownloads: number;
    openReports: number;
  };
  users: {
    id: number;
    email: string;
    role: string;
    isSuspended: boolean;
    storageUsedBytes: number;
    displayName: string | null;
    createdAt: string;
  }[];
  documents: {
    id: number;
    title: string;
    subject: string;
    visibility: string;
    moderationStatus: string;
    fileSizeBytes: number;
    downloadCount: number;
    ownerEmail: string | null;
    createdAt: string;
  }[];
  reports: {
    id: number;
    documentId: number;
    reason: string;
    details: string;
    status: string;
    resolutionNotes: string;
    documentTitle: string | null;
    reporterEmail: string | null;
    createdAt: string;
  }[];
  auditLogs: {
    id: number;
    action: string;
    targetType: string;
    targetId: string;
    actorEmail: string | null;
    createdAt: string;
  }[];
  uploadLogs: {
    id: number;
    fileName: string;
    fileSizeBytes: number;
    status: string;
    reason: string;
    userEmail: string | null;
    createdAt: string;
  }[];
  activeSessions: ActiveSessionView[];
}

interface CategoryItem {
  id: number;
  name: string;
  slug: string;
  publicCount: number;
}

export default function AdminPage() {
  const { theme, toggleTheme } = useTheme();

  // Admin Bearer token is kept exclusively in React memory (never localStorage/sessionStorage).
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminIdentity, setAdminIdentity] = useState<AdminIdentity | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [configured, setConfigured] = useState<boolean>(true);
  const [statusError, setStatusError] = useState<string | null>(null);

  // Login / One-time setup form state
  const [displayName, setDisplayName] = useState('Platform Administrator');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Console state
  const [tab, setTab] = useState<AdminTab>('overview');
  const [data, setData] = useState<AdminPayload | null>(null);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  const [userSearch, setUserSearch] = useState('');
  const [docSearch, setDocSearch] = useState('');
  const [reportNotes, setReportNotes] = useState<Record<number, string>>({});
  const [newCatName, setNewCatName] = useState('');
  const [newCatSlug, setNewCatSlug] = useState('');

  const checkStatus = useCallback(async () => {
    setStatusLoading(true);
    setStatusError(null);
    try {
      const res = await fetch('/api/admin/auth/status', { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) {
        setStatusError(json.error || 'Unable to verify admin portal status.');
        return;
      }
      setConfigured(Boolean(json.configured));
    } catch {
      setStatusError('Unable to reach server. Please refresh.');
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => {
      void checkStatus();
    });
  }, [checkStatus]);

  const loadConsoleData = useCallback(async (token: string) => {
    setLoadingData(true);
    setDataError(null);
    try {
      const [adminRes, catRes] = await Promise.all([
        fetch('/api/admin', {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        }),
        fetch('/api/categories', { cache: 'no-store' }),
      ]);
      const adminJson = await adminRes.json();
      if (adminRes.status === 401 || adminRes.status === 403) {
        setAdminToken(null);
        setAdminIdentity(null);
        setData(null);
        setAuthError(adminJson.error || 'Your admin session expired. Sign in again.');
        return;
      }
      if (!adminRes.ok) {
        setDataError(adminJson.error || 'Unable to load admin console.');
        return;
      }
      setData(adminJson);
      if (adminJson.currentAdmin) {
        setAdminIdentity({
          email: adminJson.currentAdmin.email,
          displayName: adminJson.currentAdmin.displayName,
          source: adminJson.currentAdmin.source,
        });
      }
      const catJson = await catRes.json();
      setCategories(catJson.categories ?? []);
    } catch {
      setDataError('Unable to load platform metrics.');
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (adminToken) {
      const token = adminToken;
      queueMicrotask(() => {
        void loadConsoleData(token);
      });
    }
  }, [adminToken, loadConsoleData]);

  const hasLetterAndNumber = /[A-Za-z]/.test(password) && /\d/.test(password);
  const passwordStrongEnough = password.length >= 10 && hasLetterAndNumber;

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    if (!passwordStrongEnough) {
      setAuthError('Password must be at least 10 characters and include letters and numbers.');
      return;
    }
    if (password !== confirmPassword) {
      setAuthError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/auth/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          password,
          displayName: displayName.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        if (res.status === 409) {
          setConfigured(true);
        }
        setAuthError(json.error || 'Unable to complete admin setup.');
        return;
      }

      setConfigured(true);
      setAdminToken(json.token);
      setAdminIdentity(json.admin);
      setPassword('');
      setConfirmPassword('');
      toast.success('Admin account created and signed in.');
    } catch {
      setAuthError('Unable to connect to server.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          password,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setAuthError(json.error || 'Invalid admin email or password.');
        return;
      }

      setAdminToken(json.token);
      setAdminIdentity(json.admin);
      setPassword('');
      toast.success('Signed in to Admin Console.');
    } catch {
      setAuthError('Unable to connect to server.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    if (adminToken) {
      try {
        await fetch('/api/admin/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${adminToken}` },
        });
      } catch {
        // Ignore network errors on logout; still clear local memory token.
      }
    }
    setAdminToken(null);
    setAdminIdentity(null);
    setData(null);
    setEmail('');
    setPassword('');
    setTab('overview');
    toast.success('Signed out of Admin Console.');
  };

  const adminPatch = async (payload: Record<string, unknown>, successMsg: string) => {
    if (!adminToken) return;
    const res = await fetch('/api/admin', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (res.status === 401 || res.status === 403) {
      setAdminToken(null);
      setAdminIdentity(null);
      setData(null);
      setAuthError(json.error || 'Session expired.');
      return;
    }
    if (!res.ok) {
      toast.error(json.error || 'Action failed.');
      return;
    }
    toast.success(successMsg);
    await loadConsoleData(adminToken);
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    const res = await fetch('/api/categories', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        name: newCatName.trim(),
        slug: newCatSlug.trim().toLowerCase(),
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      toast.error(json.error || 'Could not create category.');
      return;
    }
    setNewCatName('');
    setNewCatSlug('');
    toast.success('Category added.');
    await loadConsoleData(adminToken);
  };

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return data?.users ?? [];
    return (data?.users ?? []).filter(
      (u) =>
        u.email.toLowerCase().includes(q) ||
        (u.displayName ?? '').toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q)
    );
  }, [data?.users, userSearch]);

  const filteredDocs = useMemo(() => {
    const q = docSearch.trim().toLowerCase();
    if (!q) return data?.documents ?? [];
    return (data?.documents ?? []).filter(
      (d) =>
        d.title.toLowerCase().includes(q) ||
        d.subject.toLowerCase().includes(q) ||
        (d.ownerEmail ?? '').toLowerCase().includes(q)
    );
  }, [data?.documents, docSearch]);

  // --- Gate views: loading / first-run setup / dedicated admin sign-in ---
  if (!adminToken) {
    return (
      <div className="min-h-screen flex flex-col bg-[#FAF9F6] dark:bg-[#111110]">
        <header className="h-16 flex items-center justify-between border-b border-[#E4E0D8] px-6 dark:border-[#2E2D2A]">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-xs font-medium text-[#57534E] hover:text-[#1C1917] dark:text-[#A8A29E] dark:hover:text-[#F5F5F4]"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to StudyVault
          </Link>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle theme"
            className="h-9 w-9 inline-flex items-center justify-center rounded-md text-[#66615B] hover:bg-[#F2F0EB] dark:text-[#A8A29E] dark:hover:bg-[#222220]"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </header>

        <main className="flex-1 flex items-center justify-center px-6 py-16">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25 }}
            className="w-full max-w-md rounded-xl border border-[#E4E0D8] bg-white p-8 shadow-sm space-y-6 dark:border-[#2E2D2A] dark:bg-[#181817]"
          >
            {statusLoading ? (
              <div className="py-10 flex flex-col items-center gap-3 text-sm text-[#66615B]">
                <Loader2 className="h-5 w-5 animate-spin text-[#1E3A8A]" />
                <span>Verifying portal status…</span>
              </div>
            ) : statusError ? (
              <div className="space-y-4 text-center">
                <AlertCircle className="h-8 w-8 mx-auto text-[#B91C1C]" />
                <p className="text-sm text-[#B91C1C]">{statusError}</p>
                <Button variant="outline" size="sm" onClick={() => void checkStatus()}>
                  Retry
                </Button>
              </div>
            ) : !configured ? (
              <>
                <div className="space-y-2">
                  <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[#EFF6FF] text-[#1E3A8A] dark:bg-[#1E3A8A]/25 dark:text-[#60A5FA]">
                    <ShieldCheck className="h-5 w-5" />
                  </div>
                  <h1 className="font-serif text-2xl font-semibold tracking-tight text-[#1C1917] dark:text-[#F5F5F4]">
                    Admin Account Setup
                  </h1>
                  <p className="text-xs leading-relaxed text-[#66615B] dark:text-[#A8A29E]">
                    One-time setup. Create a dedicated admin email and password separate from
                    regular student accounts. Once claimed, this setup screen locks permanently.
                  </p>
                </div>

                {authError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs text-[#991B1B] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{authError}</span>
                  </div>
                )}

                <form onSubmit={handleSetupSubmit} className="space-y-4">
                  <div className="space-y-1.5">
                    <label htmlFor="setup-name" className="text-xs font-medium">
                      Admin name
                    </label>
                    <Input
                      id="setup-name"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Platform Administrator"
                      className="h-10"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="setup-email" className="text-xs font-medium">
                      Dedicated admin email (Gmail or custom)
                    </label>
                    <Input
                      id="setup-email"
                      type="email"
                      required
                      autoComplete="username"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="your-admin-email@gmail.com"
                      className="h-10"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label htmlFor="setup-password" className="text-xs font-medium">
                        Admin password
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="inline-flex items-center gap-1 text-[11px] text-[#57534E] hover:text-[#1C1917] dark:text-[#A8A29E]"
                      >
                        {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        {showPassword ? 'Hide' : 'Show'}
                      </button>
                    </div>
                    <Input
                      id="setup-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimum 10 characters"
                      className="h-10"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="setup-confirm" className="text-xs font-medium">
                      Confirm password
                    </label>
                    <Input
                      id="setup-confirm"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repeat admin password"
                      className="h-10"
                    />
                  </div>

                  <div className="rounded-md bg-[#FAF9F6] px-3 py-2.5 text-[11px] space-y-1 text-[#57534E] border border-[#E4E0D8] dark:bg-[#111110] dark:border-[#2E2D2A] dark:text-[#A8A29E]">
                    <p className="flex items-center gap-1.5">
                      <CheckCircle2
                        className={`h-3.5 w-3.5 ${
                          password.length >= 10 ? 'text-[#15803D]' : 'text-[#A8A29E]'
                        }`}
                      />
                      At least 10 characters
                    </p>
                    <p className="flex items-center gap-1.5">
                      <CheckCircle2
                        className={`h-3.5 w-3.5 ${
                          hasLetterAndNumber ? 'text-[#15803D]' : 'text-[#A8A29E]'
                        }`}
                      />
                      Includes both letters and numbers
                    </p>
                  </div>

                  <Button type="submit" className="w-full h-11" disabled={submitting}>
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Creating admin account…
                      </>
                    ) : (
                      'Create Admin Account'
                    )}
                  </Button>
                </form>
              </>
            ) : (
              <>
                <div className="space-y-2">
                  <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[#1C1917] text-[#FAF9F6] dark:bg-[#F5F5F4] dark:text-[#111110]">
                    <Lock className="h-5 w-5" />
                  </div>
                  <h1 className="font-serif text-2xl font-semibold tracking-tight text-[#1C1917] dark:text-[#F5F5F4]">
                    Admin Sign In
                  </h1>
                  <p className="text-xs leading-relaxed text-[#66615B] dark:text-[#A8A29E]">
                    Restricted portal. Enter your dedicated administrator email and password.
                    Regular student accounts cannot sign in here.
                  </p>
                </div>

                {authError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs text-[#991B1B] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{authError}</span>
                  </div>
                )}

                <form onSubmit={handleLoginSubmit} className="space-y-4">
                  <div className="space-y-1.5">
                    <label htmlFor="admin-email" className="text-xs font-medium">
                      Admin email
                    </label>
                    <Input
                      id="admin-email"
                      type="email"
                      required
                      autoComplete="username"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="admin@example.com"
                      className="h-10"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label htmlFor="admin-password" className="text-xs font-medium">
                        Password
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="inline-flex items-center gap-1 text-[11px] text-[#57534E] hover:text-[#1C1917] dark:text-[#A8A29E]"
                      >
                        {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        {showPassword ? 'Hide' : 'Show'}
                      </button>
                    </div>
                    <Input
                      id="admin-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter admin password"
                      className="h-10"
                    />
                  </div>

                  <Button type="submit" className="w-full h-11" disabled={submitting}>
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Verifying…
                      </>
                    ) : (
                      'Sign in to Console'
                    )}
                  </Button>
                </form>
              </>
            )}
          </motion.div>
        </main>
      </div>
    );
  }

  // --- Authenticated Admin Console ---
  return (
    <div className="min-h-screen flex flex-col bg-[#FAF9F6] dark:bg-[#111110]">
      <header className="sticky top-0 z-30 border-b border-[#E4E0D8] bg-[#FAF9F6]/95 backdrop-blur-sm dark:border-[#2E2D2A] dark:bg-[#111110]/95">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-6">
          <div className="flex items-center gap-3 min-w-0">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#1C1917] text-[#FAF9F6] dark:bg-[#F5F5F4] dark:text-[#111110]">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h1 className="font-serif text-lg font-semibold leading-tight text-[#1C1917] dark:text-[#F5F5F4] truncate">
                StudyVault Admin
              </h1>
              <p className="text-[11px] font-mono text-[#66615B] dark:text-[#A8A29E] truncate">
                {adminIdentity?.email}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => adminToken && void loadConsoleData(adminToken)}
              disabled={loadingData}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingData ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </Button>
            <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
              <Link href="/">View Site</Link>
            </Button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="h-9 w-9 inline-flex items-center justify-center rounded-md text-[#66615B] hover:bg-[#F2F0EB] dark:text-[#A8A29E] dark:hover:bg-[#222220]"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <Button type="button" variant="destructive" size="sm" onClick={() => void handleLogout()}>
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-8 space-y-8">
        {loadingData && !data ? (
          <div className="py-12 flex items-center gap-2 text-sm text-[#66615B]">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading platform metrics…
          </div>
        ) : dataError || !data ? (
          <p className="text-sm text-[#B91C1C]">{dataError || 'Unable to load console.'}</p>
        ) : (
          <>
            {/* Platform Metrics */}
            <div className="grid grid-cols-2 sm:grid-cols-4 divide-x divide-[#E4E0D8] rounded-lg border border-[#E4E0D8] bg-white dark:divide-[#2E2D2A] dark:border-[#2E2D2A] dark:bg-[#181817]">
              <div className="p-5">
                <p className="text-xs text-[#66615B]">Users</p>
                <p className="mt-1 font-mono text-2xl font-medium tabular-nums">
                  {data.stats.totalUsers}
                </p>
              </div>
              <div className="p-5">
                <p className="text-xs text-[#66615B]">Documents</p>
                <p className="mt-1 font-mono text-2xl font-medium tabular-nums">
                  {data.stats.totalDocuments}
                </p>
                <p className="mt-0.5 text-[11px] font-mono text-[#78716C] tabular-nums">
                  {formatBytes(data.stats.totalStorageBytes)}
                </p>
              </div>
              <div className="p-5 border-t sm:border-t-0 border-[#E4E0D8] dark:border-[#2E2D2A]">
                <p className="text-xs text-[#66615B]">Total downloads</p>
                <p className="mt-1 font-mono text-2xl font-medium tabular-nums">
                  {data.stats.totalDownloads}
                </p>
              </div>
              <div className="p-5 border-t sm:border-t-0 border-[#E4E0D8] dark:border-[#2E2D2A]">
                <p className="text-xs text-[#66615B]">Open reports</p>
                <p className="mt-1 font-mono text-2xl font-medium tabular-nums">
                  {data.stats.openReports}
                </p>
              </div>
            </div>

            {/* Section Tabs */}
            <div className="flex flex-wrap gap-1.5 border-b border-[#E4E0D8] pb-3 dark:border-[#2E2D2A]">
              {(
                [
                  ['overview', 'Audit Log'],
                  ['users', `Users (${data.users.length})`],
                  ['documents', `Documents (${data.documents.length})`],
                  ['reports', `Reports (${data.reports.length})`],
                  ['categories', `Categories (${categories.length})`],
                  ['uploads', `Uploads (${data.uploadLogs.length})`],
                  ['security', 'Security'],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setTab(k)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                    tab === k
                      ? 'bg-[#1E3A8A] text-white dark:bg-[#2563EB]'
                      : 'text-[#57534E] hover:bg-[#F2F0EB] dark:text-[#A8A29E] dark:hover:bg-[#222220]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {tab === 'overview' && (
              <div className="overflow-x-auto rounded-lg border border-[#E4E0D8] bg-white dark:border-[#2E2D2A] dark:bg-[#181817]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E4E0D8] bg-[#FAF9F6] text-[#66615B] dark:border-[#2E2D2A] dark:bg-[#161615]">
                    <tr>
                      <th className="px-4 py-3">Action</th>
                      <th className="px-4 py-3">Target</th>
                      <th className="px-4 py-3">Actor</th>
                      <th className="px-4 py-3 text-right">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E0D8] dark:divide-[#2E2D2A]">
                    {data.auditLogs.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-4 py-8 text-center text-[#66615B]">
                          No audit events logged yet.
                        </td>
                      </tr>
                    ) : (
                      data.auditLogs.map((log) => (
                        <tr key={log.id}>
                          <td className="px-4 py-3 font-mono">{log.action}</td>
                          <td className="px-4 py-3">
                            {log.targetType} {log.targetId ? `#${log.targetId}` : ''}
                          </td>
                          <td className="px-4 py-3">{log.actorEmail ?? 'System'}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">
                            {formatDate(log.createdAt)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {tab === 'users' && (
              <div className="space-y-4">
                <div className="relative max-w-sm">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#78716C]" />
                  <Input
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Filter users by email, name, or role…"
                    className="pl-9"
                  />
                </div>
                <div className="overflow-x-auto rounded-lg border border-[#E4E0D8] bg-white dark:border-[#2E2D2A] dark:bg-[#181817]">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#E4E0D8] bg-[#FAF9F6] text-[#66615B] dark:border-[#2E2D2A] dark:bg-[#161615]">
                      <tr>
                        <th className="px-4 py-3">User</th>
                        <th className="px-4 py-3">Role</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3 text-right">Storage</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4E0D8] dark:divide-[#2E2D2A]">
                      {filteredUsers.map((u) => (
                        <tr key={u.id}>
                          <td className="px-4 py-3">
                            <p className="font-medium text-[#1C1917] dark:text-[#F5F5F4]">
                              {u.displayName || u.email}
                            </p>
                            <p className="text-[#66615B]">{u.email}</p>
                          </td>
                          <td className="px-4 py-3 capitalize">{u.role}</td>
                          <td className="px-4 py-3">
                            {u.isSuspended ? (
                              <span className="text-[#B91C1C] font-medium">Suspended</span>
                            ) : (
                              'Active'
                            )}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">
                            {formatBytes(u.storageUsedBytes)}
                          </td>
                          <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                            {u.id !== data.currentAdmin?.id && (
                              <>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() =>
                                    void adminPatch(
                                      {
                                        action: 'set_role',
                                        userId: u.id,
                                        role: u.role === 'admin' ? 'student' : 'admin',
                                      },
                                      'User role updated.'
                                    )
                                  }
                                >
                                  {u.role === 'admin' ? 'Make Student' : 'Make Admin'}
                                </Button>
                                <Button
                                  variant={u.isSuspended ? 'secondary' : 'destructive'}
                                  size="sm"
                                  onClick={() =>
                                    void adminPatch(
                                      {
                                        action: 'toggle_suspend',
                                        userId: u.id,
                                        isSuspended: !u.isSuspended,
                                      },
                                      u.isSuspended ? 'User unsuspended.' : 'User suspended.'
                                    )
                                  }
                                >
                                  {u.isSuspended ? 'Restore' : 'Suspend'}
                                </Button>
                              </>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {tab === 'documents' && (
              <div className="space-y-4">
                <div className="relative max-w-sm">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#78716C]" />
                  <Input
                    value={docSearch}
                    onChange={(e) => setDocSearch(e.target.value)}
                    placeholder="Filter documents by title, subject, or owner…"
                    className="pl-9"
                  />
                </div>
                <div className="overflow-x-auto rounded-lg border border-[#E4E0D8] bg-white dark:border-[#2E2D2A] dark:bg-[#181817]">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#E4E0D8] bg-[#FAF9F6] text-[#66615B] dark:border-[#2E2D2A] dark:bg-[#161615]">
                      <tr>
                        <th className="px-4 py-3">Title</th>
                        <th className="px-4 py-3">Owner</th>
                        <th className="px-4 py-3">Visibility</th>
                        <th className="px-4 py-3">Moderation</th>
                        <th className="px-4 py-3 text-right">Size</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4E0D8] dark:divide-[#2E2D2A]">
                      {filteredDocs.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-4 py-8 text-center text-[#66615B]">
                            No documents match your search.
                          </td>
                        </tr>
                      ) : (
                        filteredDocs.map((d) => (
                          <tr key={d.id}>
                            <td className="px-4 py-3">
                              <Link
                                href={`/documents/${d.id}`}
                                className="font-medium text-[#1E3A8A] hover:underline dark:text-[#60A5FA]"
                              >
                                {d.title}
                              </Link>
                              <p className="text-[11px] text-[#78716C]">{d.subject}</p>
                            </td>
                            <td className="px-4 py-3">{d.ownerEmail}</td>
                            <td className="px-4 py-3 capitalize">{d.visibility}</td>
                            <td className="px-4 py-3 capitalize">{d.moderationStatus}</td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums">
                              {formatBytes(d.fileSizeBytes)}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <Button
                                variant={d.moderationStatus === 'removed' ? 'outline' : 'destructive'}
                                size="sm"
                                onClick={() =>
                                  void adminPatch(
                                    {
                                      action: 'moderate_document',
                                      documentId: d.id,
                                      moderationStatus:
                                        d.moderationStatus === 'removed' ? 'approved' : 'removed',
                                    },
                                    d.moderationStatus === 'removed'
                                      ? 'Document restored.'
                                      : 'Document removed from public access.'
                                  )
                                }
                              >
                                {d.moderationStatus === 'removed' ? 'Restore' : 'Remove'}
                              </Button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {tab === 'reports' && (
              <div className="space-y-3">
                {data.reports.length === 0 ? (
                  <p className="text-sm text-[#66615B] py-6">No reports submitted.</p>
                ) : (
                  data.reports.map((rep) => (
                    <div
                      key={rep.id}
                      className="rounded-lg border border-[#E4E0D8] bg-white p-4 text-xs space-y-3 dark:border-[#2E2D2A] dark:bg-[#181817]"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="space-y-1">
                          <p className="font-medium text-sm text-[#1C1917] dark:text-[#F5F5F4]">
                            {rep.documentTitle || `Document #${rep.documentId}`}
                          </p>
                          <p className="text-[#66615B]">
                            Reason: {rep.reason} · Status: {rep.status} · Reported by{' '}
                            {rep.reporterEmail || 'Guest'}
                          </p>
                          {rep.details && <p className="text-[#57534E]">{rep.details}</p>}
                          {rep.resolutionNotes && (
                            <p className="text-[#166534] dark:text-[#86EFAC]">
                              Resolution: {rep.resolutionNotes}
                            </p>
                          )}
                        </div>
                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              void adminPatch(
                                {
                                  action: 'resolve_report',
                                  reportId: rep.id,
                                  status: 'dismissed',
                                  resolutionNotes: reportNotes[rep.id] ?? rep.resolutionNotes,
                                },
                                'Report dismissed.'
                              )
                            }
                          >
                            Dismiss
                          </Button>
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={() =>
                              void adminPatch(
                                {
                                  action: 'resolve_report',
                                  reportId: rep.id,
                                  status: 'action_taken',
                                  resolutionNotes: reportNotes[rep.id] ?? rep.resolutionNotes,
                                },
                                'Report marked action taken.'
                              )
                            }
                          >
                            Mark resolved
                          </Button>
                        </div>
                      </div>
                      <Input
                        value={reportNotes[rep.id] ?? ''}
                        onChange={(e) =>
                          setReportNotes((prev) => ({ ...prev, [rep.id]: e.target.value }))
                        }
                        placeholder="Optional resolution note…"
                        className="max-w-md h-8 text-xs"
                      />
                    </div>
                  ))
                )}
              </div>
            )}

            {tab === 'categories' && (
              <div className="space-y-5 max-w-2xl">
                <form onSubmit={handleCreateCategory} className="flex flex-col sm:flex-row gap-2.5">
                  <Input
                    required
                    value={newCatName}
                    onChange={(e) => {
                      setNewCatName(e.target.value);
                      setNewCatSlug(
                        e.target.value
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, '-')
                          .replace(/^-|-$/g, '')
                      );
                    }}
                    placeholder="Category name"
                  />
                  <Input
                    required
                    value={newCatSlug}
                    onChange={(e) => setNewCatSlug(e.target.value)}
                    placeholder="slug-name"
                  />
                  <Button type="submit">Add</Button>
                </form>
                <div className="divide-y divide-[#E4E0D8] border-y border-[#E4E0D8] text-sm dark:divide-[#2E2D2A] dark:border-[#2E2D2A]">
                  {categories.map((cat) => (
                    <div key={cat.id} className="flex items-center justify-between py-3">
                      <div>
                        <span className="font-medium">{cat.name}</span>{' '}
                        <span className="text-xs font-mono text-[#66615B]">
                          /{cat.slug} · {cat.publicCount} docs
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void adminPatch(
                            { action: 'delete_category', categoryId: cat.id },
                            'Category deleted.'
                          )
                        }
                        aria-label={`Delete ${cat.name}`}
                        className="p-1.5 text-[#78716C] hover:text-[#B91C1C]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {tab === 'uploads' && (
              <div className="overflow-x-auto rounded-lg border border-[#E4E0D8] bg-white dark:border-[#2E2D2A] dark:bg-[#181817]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E4E0D8] bg-[#FAF9F6] text-[#66615B] dark:border-[#2E2D2A] dark:bg-[#161615]">
                    <tr>
                      <th className="px-4 py-3">File</th>
                      <th className="px-4 py-3">User</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Size</th>
                      <th className="px-4 py-3 text-right">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E0D8] dark:divide-[#2E2D2A]">
                    {data.uploadLogs.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-[#66615B]">
                          No upload events logged yet.
                        </td>
                      </tr>
                    ) : (
                      data.uploadLogs.map((item) => (
                        <tr key={item.id}>
                          <td className="px-4 py-3">
                            <p className="font-medium">{item.fileName}</p>
                            {item.reason && (
                              <p className="text-[11px] text-[#78716C]">{item.reason}</p>
                            )}
                          </td>
                          <td className="px-4 py-3">{item.userEmail ?? 'Unknown'}</td>
                          <td className="px-4 py-3 capitalize">{item.status}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">
                            {formatBytes(item.fileSizeBytes)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">
                            {formatDate(item.createdAt)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {tab === 'security' && (
              <AdminSecurityPanel
                adminToken={adminToken}
                currentEmail={adminIdentity?.email ?? ''}
                currentDisplayName={adminIdentity?.displayName ?? 'Platform Administrator'}
                credentialSource={data.credentialSource}
                activeSessions={data.activeSessions}
                onUpdated={(next) =>
                  setAdminIdentity((prev) =>
                    prev
                      ? { ...prev, email: next.email, displayName: next.displayName }
                      : { email: next.email, displayName: next.displayName, source: 'database' }
                  )
                }
                onRefresh={() => loadConsoleData(adminToken)}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}
