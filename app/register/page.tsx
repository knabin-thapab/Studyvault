'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  Check,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  Mail,
  User,
} from 'lucide-react';
import { toast } from 'sonner';
import { AuthShell } from '../../components/auth/auth-shell';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import {
  auth,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  setAuthPersistence,
  signInWithGoogle,
  updateProfile,
} from '../../src/lib/firebase';
import { isSafeInternalPath } from '../../src/lib/category-icons';
import { useAuth } from '../../components/providers/auth-provider';

function mapRegisterError(err: unknown): string {
  const code = (err as { code?: string })?.code ?? '';
  switch (code) {
    case 'auth/operation-not-allowed':
      return 'Email sign-up is disabled in Firebase Console. Use Continue with Google above for instant access.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Switch to Sign in.';
    case 'auth/weak-password':
      return 'Password is too weak. Use at least 8 characters with letters and numbers.';
    case 'auth/invalid-email':
      return 'Enter a valid email address.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-up window was closed.';
    case 'auth/popup-blocked':
      return 'Popup blocked by your browser. Allow popups and try again.';
    default:
      return err instanceof Error ? err.message : 'Could not create account.';
  }
}

function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { appUser, loading: authLoading, refreshProfile } = useAuth();
  const nextPath = isSafeInternalPath(searchParams.get('next'), '/dashboard');

  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && appUser) {
      router.replace(nextPath);
    }
  }, [appUser, authLoading, nextPath, router]);

  const strength = useMemo(() => {
    const checks = {
      length: password.length >= 8,
      upper: /[A-Z]/.test(password),
      number: /\d/.test(password),
      symbol: /[^A-Za-z0-9]/.test(password),
    };
    const score = Object.values(checks).filter(Boolean).length;
    const label =
      score <= 1 ? 'Weak' : score === 2 ? 'Fair' : score === 3 ? 'Good' : 'Strong';
    const barColor =
      score <= 1
        ? 'bg-[#DC2626]'
        : score === 2
        ? 'bg-[#D97706]'
        : score === 3
        ? 'bg-[#2563EB]'
        : 'bg-[#16A34A]';
    return { checks, score, label, barColor };
  }, [password]);

  const passwordsMatch = !confirmPassword || password === confirmPassword;

  const handleGoogle = async () => {
    setError(null);
    setSubmitting(true);
    try {
      await setAuthPersistence(true);
      await signInWithGoogle();
      const syncResult = await refreshProfile(true);
      if (!syncResult.ok) {
        setError(
          syncResult.error ||
            'Signed in with Google, but your StudyVault account could not sync. Please try again.'
        );
        return;
      }
      toast.success('Account ready.');
      router.replace(nextPath);
    } catch (err) {
      setError(mapRegisterError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!displayName.trim()) {
      setError('Enter your name.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Enter a valid email address.');
      return;
    }
    if (!strength.checks.length) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await setAuthPersistence(true);
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      await updateProfile(cred.user, { displayName: displayName.trim() });
      try {
        await sendEmailVerification(cred.user);
      } catch {
        // Best effort verification email
      }
      const syncResult = await refreshProfile(true);
      if (!syncResult.ok) {
        setError(
          syncResult.error ||
            'Account created, but profile sync failed. Please try signing in again.'
        );
        return;
      }
      toast.success('Account created.');
      router.replace(nextPath);
    } catch (err) {
      setError(mapRegisterError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell mode="register" nextPath={nextPath}>
      <div className="space-y-1">
        <h1 className="font-serif text-3xl font-semibold tracking-tight text-[#1C1917] dark:text-[#F5F5F4]">
          Create account
        </h1>
        <p className="text-sm text-[#66615B] dark:text-[#A8A29E]">
          Sync highlights, sticky notes, folders, and private PDFs.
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

      <form onSubmit={handleRegister} className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="name" className="text-xs font-medium text-[#44403C] dark:text-[#D6D3D1]">
            Full name
          </label>
          <div className="relative">
            <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#78716C]" />
            <Input
              id="name"
              required
              autoComplete="name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Your name"
              className="h-11 pl-9"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="reg-email" className="text-xs font-medium text-[#44403C] dark:text-[#D6D3D1]">
            Email
          </label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#78716C]" />
            <Input
              id="reg-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@university.edu"
              className="h-11 pl-9"
            />
          </div>
        </div>

        <div className="space-y-2">
          <label htmlFor="reg-password" className="text-xs font-medium text-[#44403C] dark:text-[#D6D3D1]">
            Password
          </label>
          <div className="relative">
            <Input
              id="reg-password"
              type={showPassword ? 'text' : 'password'}
              required
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters"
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

          {password.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5">
                {[1, 2, 3, 4].map((step) => (
                  <div
                    key={step}
                    className={`h-1.5 flex-1 rounded-full transition-colors ${
                      strength.score >= step
                        ? strength.barColor
                        : 'bg-[#E4E0D8] dark:bg-[#2E2D2A]'
                    }`}
                  />
                ))}
                <span className="ml-1 text-[11px] font-medium text-[#57534E] dark:text-[#A8A29E]">
                  {strength.label}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1 text-[11px] text-[#66615B] dark:text-[#A8A29E]">
                <span className={`inline-flex items-center gap-1 ${strength.checks.length ? 'text-[#16A34A]' : ''}`}>
                  <Check className="h-3 w-3" /> 8+ characters
                </span>
                <span className={`inline-flex items-center gap-1 ${strength.checks.upper ? 'text-[#16A34A]' : ''}`}>
                  <Check className="h-3 w-3" /> Uppercase letter
                </span>
                <span className={`inline-flex items-center gap-1 ${strength.checks.number ? 'text-[#16A34A]' : ''}`}>
                  <Check className="h-3 w-3" /> Number
                </span>
                <span className={`inline-flex items-center gap-1 ${strength.checks.symbol ? 'text-[#16A34A]' : ''}`}>
                  <Check className="h-3 w-3" /> Symbol
                </span>
              </div>
            </div>
          )}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="confirm" className="text-xs font-medium text-[#44403C] dark:text-[#D6D3D1]">
            Confirm password
          </label>
          <Input
            id="confirm"
            type={showPassword ? 'text' : 'password'}
            required
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Repeat password"
            className={`h-11 ${!passwordsMatch ? 'border-[#DC2626]' : ''}`}
          />
          {!passwordsMatch && (
            <p className="text-[11px] text-[#DC2626]">Passwords do not match.</p>
          )}
        </div>

        <Button type="submit" className="w-full h-11 font-medium" disabled={submitting}>
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Creating account…
            </>
          ) : (
            'Create account'
          )}
        </Button>
      </form>
    </AuthShell>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={<div className="p-12 text-center text-sm text-[#66615B]">Loading…</div>}>
      <RegisterForm />
    </Suspense>
  );
}
