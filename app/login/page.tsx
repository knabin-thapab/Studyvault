'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  Mail,
} from 'lucide-react';
import { toast } from 'sonner';
import { AuthShell } from '../../components/auth/auth-shell';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import {
  auth,
  sendPasswordResetEmail,
  setAuthPersistence,
  signInWithEmailAndPassword,
  signInWithGoogle,
} from '../../src/lib/firebase';
import { isSafeInternalPath } from '../../src/lib/category-icons';
import { useAuth } from '../../components/providers/auth-provider';

function mapAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code ?? '';
  switch (code) {
    case 'auth/operation-not-allowed':
      return 'Email sign-in is disabled in Firebase Console. Use Continue with Google below.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password.';
    case 'auth/invalid-email':
      return 'Enter a valid email address.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in window was closed.';
    case 'auth/popup-blocked':
      return 'Popup blocked by your browser. Allow popups and try again.';
    case 'auth/network-request-failed':
      return 'Network error. Check your connection and try again.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a minute and try again.';
    default:
      return err instanceof Error ? err.message : 'Sign-in failed. Please try again.';
  }
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { appUser, loading: authLoading, refreshProfile } = useAuth();
  const nextPath = isSafeInternalPath(searchParams.get('next'), '/dashboard');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [resetMode, setResetMode] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && appUser) {
      router.replace(nextPath);
    }
  }, [appUser, authLoading, nextPath, router]);

  const emailTrimmed = email.trim();
  const isEmailValid = !emailTrimmed || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrimmed);

  const handleGoogle = async () => {
    setError(null);
    setSubmitting(true);
    try {
      await setAuthPersistence(rememberMe);
      await signInWithGoogle();
      const syncResult = await refreshProfile(true);
      if (!syncResult.ok) {
        setError(
          syncResult.error ||
            'Signed in with Google, but your StudyVault account could not sync. Please try again.'
        );
        return;
      }
      toast.success('Signed in.');
      router.replace(nextPath);
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrimmed)) {
      setError('Enter a valid email address.');
      return;
    }

    setSubmitting(true);
    try {
      if (resetMode) {
        await sendPasswordResetEmail(auth, emailTrimmed);
        setResetSent(true);
        toast.success('Password reset link sent.');
      } else {
        await setAuthPersistence(rememberMe);
        await signInWithEmailAndPassword(auth, emailTrimmed, password);
        const syncResult = await refreshProfile(true);
        if (!syncResult.ok) {
          setError(
            syncResult.error ||
              'Signed in, but your StudyVault account could not sync. Please try again.'
          );
          return;
        }
        toast.success('Welcome back.');
        router.replace(nextPath);
      }
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell mode="login" nextPath={nextPath}>
      <div className="space-y-1">
        <h1 className="font-serif text-3xl font-semibold tracking-tight text-[#1C1917] dark:text-[#F5F5F4]">
          {resetMode ? 'Reset password' : 'Welcome back'}
        </h1>
        <p className="text-sm text-[#66615B] dark:text-[#A8A29E]">
          {resetMode
            ? 'We will send a password reset link to your email.'
            : 'Sign in to access your vault, notes, and saved PDFs.'}
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {resetMode && resetSent ? (
        <div className="space-y-4 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-5 dark:border-[#166534] dark:bg-[#052E16]/40">
          <div className="flex items-start gap-2.5 text-sm text-[#166534] dark:text-[#86EFAC]">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
            <div>
              <p className="font-medium">Check your inbox</p>
              <p className="mt-1 text-xs opacity-90">
                A reset link was sent to <span className="font-medium">{emailTrimmed}</span>.
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setResetSent(false);
                setError(null);
              }}
            >
              Send again
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setResetMode(false);
                setResetSent(false);
                setError(null);
              }}
            >
              Back to sign in
            </Button>
          </div>
        </div>
      ) : (
        <>
          {!resetMode && (
            <>
              <Button
                type="button"
                variant="outline"
                className="w-full h-11 font-medium border-[#D6D1C7] hover:bg-[#FAF9F6] dark:border-[#3A3834] dark:hover:bg-[#222220]"
                onClick={handleGoogle}
                disabled={submitting}
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Globe className="h-4 w-4 text-[#1E3A8A] dark:text-[#60A5FA]" />
                )}
                <span>Continue with Google</span>
              </Button>

              <div className="flex items-center gap-3 text-xs text-[#78716C]">
                <span className="h-px flex-1 bg-[#E4E0D8] dark:bg-[#2E2D2A]" />
                <span>or use email</span>
                <span className="h-px flex-1 bg-[#E4E0D8] dark:bg-[#2E2D2A]" />
              </div>
            </>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="email" className="text-xs font-medium text-[#44403C] dark:text-[#D6D3D1]">
                Email
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#78716C]" />
                <Input
                  id="email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@university.edu"
                  className={`h-11 pl-9 ${!isEmailValid ? 'border-[#DC2626]' : ''}`}
                />
              </div>
              {!isEmailValid && (
                <p className="text-[11px] text-[#DC2626]">Enter a valid email address.</p>
              )}
            </div>

            {!resetMode && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="password"
                    className="text-xs font-medium text-[#44403C] dark:text-[#D6D3D1]"
                  >
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setResetMode(true);
                      setResetSent(false);
                      setError(null);
                    }}
                    className="text-xs font-medium text-[#1E3A8A] hover:underline dark:text-[#60A5FA]"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="h-11 pr-10"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F4]"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            )}

            {!resetMode && (
              <label className="flex items-center gap-2 text-xs text-[#57534E] dark:text-[#A8A29E] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="h-4 w-4 rounded border-[#C8C2B6] text-[#1E3A8A] focus:ring-[#1E3A8A]"
                />
                Keep me signed in on this device
              </label>
            )}

            <Button type="submit" className="w-full h-11 font-medium" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {resetMode ? 'Sending…' : 'Signing in…'}
                </>
              ) : resetMode ? (
                'Send reset link'
              ) : (
                'Sign in'
              )}
            </Button>

            {resetMode && (
              <Button
                type="button"
                variant="ghost"
                className="w-full"
                onClick={() => {
                  setResetMode(false);
                  setError(null);
                }}
              >
                Back to sign in
              </Button>
            )}
          </form>
        </>
      )}
    </AuthShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="p-12 text-center text-sm text-[#66615B]">Loading…</div>}>
      <LoginForm />
    </Suspense>
  );
}
