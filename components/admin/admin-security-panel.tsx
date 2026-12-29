'use client';

import { useState } from 'react';
import { CheckCircle2, Eye, EyeOff, KeyRound, Loader2, LogOut, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { formatDate } from '../../src/lib/format';

export interface ActiveSessionView {
  id: number;
  adminEmail: string;
  userAgent: string;
  createdAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

interface AdminSecurityPanelProps {
  adminToken: string;
  currentEmail: string;
  currentDisplayName: string;
  credentialSource: 'env' | 'database' | 'unclaimed' | 'firebase';
  activeSessions: ActiveSessionView[];
  onUpdated: (next: { email: string; displayName: string }) => void;
  onRefresh: () => Promise<void>;
}

export function AdminSecurityPanel({
  adminToken,
  currentEmail,
  currentDisplayName,
  credentialSource,
  activeSessions,
  onUpdated,
  onRefresh,
}: AdminSecurityPanelProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newEmail, setNewEmail] = useState(currentEmail);
  const [newDisplayName, setNewDisplayName] = useState(currentDisplayName);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [saving, setSaving] = useState(false);
  const [revokingId, setRevokingId] = useState<number | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const isEnvManaged = credentialSource === 'env';

  const handleSaveCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!currentPassword) {
      setFormError('Enter your current password to confirm changes.');
      return;
    }
    if (newPassword && newPassword !== confirmPassword) {
      setFormError('New password and confirmation do not match.');
      return;
    }
    if (newPassword && (newPassword.length < 10 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword))) {
      setFormError('New password must be at least 10 characters and include letters and numbers.');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/admin/auth/credentials', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          action: 'update_credentials',
          currentPassword,
          newEmail: newEmail.trim(),
          newDisplayName: newDisplayName.trim(),
          newPassword: newPassword || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFormError(json.error || 'Could not update credentials.');
        return;
      }

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onUpdated({
        email: json.admin?.email || newEmail.trim(),
        displayName: json.admin?.displayName || newDisplayName.trim(),
      });
      toast.success(
        json.revokedOtherSessions > 0
          ? `Credentials updated. Signed out ${json.revokedOtherSessions} other session(s).`
          : 'Admin credentials updated.'
      );
      await onRefresh();
    } catch {
      setFormError('Unable to reach server. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleRevokeSession = async (sessionId: number) => {
    setRevokingId(sessionId);
    try {
      const res = await fetch('/api/admin/auth/credentials', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          action: 'revoke_session',
          sessionId,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || 'Could not revoke session.');
        return;
      }
      toast.success('Session revoked.');
      await onRefresh();
    } catch {
      toast.error('Failed to revoke session.');
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div className="rounded-lg border border-[#E4E0D8] bg-white p-6 space-y-5 dark:border-[#2E2D2A] dark:bg-[#181817]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-serif text-lg font-medium text-[#1C1917] dark:text-[#F5F5F4] flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-[#1E3A8A] dark:text-[#60A5FA]" />
              Admin Credentials
            </h2>
            <p className="mt-1 text-xs text-[#66615B] dark:text-[#A8A29E]">
              Dedicated email and password used only for the Admin Console.
            </p>
          </div>
          <span className="inline-flex items-center gap-1 rounded border border-[#E4E0D8] bg-[#FAF9F6] px-2 py-1 text-[11px] font-mono text-[#57534E] dark:border-[#2E2D2A] dark:bg-[#111110] dark:text-[#A8A29E]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#15803D]" />
            {isEnvManaged ? 'env secret' : 'scrypt hash'}
          </span>
        </div>

        {isEnvManaged ? (
          <div className="rounded-md border border-[#E4E0D8] bg-[#FAF9F6] p-4 text-xs text-[#57534E] space-y-1.5 dark:border-[#2E2D2A] dark:bg-[#111110] dark:text-[#A8A29E]">
            <p className="font-medium text-[#1C1917] dark:text-[#F5F5F4]">
              Managed by server environment variables
            </p>
            <p>
              This console is currently locked to <code className="font-mono">ADMIN_EMAIL</code> and{' '}
              <code className="font-mono">ADMIN_PASSWORD</code>. Update them in your app Secrets
              panel to rotate access.
            </p>
          </div>
        ) : (
          <form onSubmit={handleSaveCredentials} className="space-y-4">
            {formError && (
              <p className="rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]">
                {formError}
              </p>
            )}

            <div className="space-y-1.5">
              <label htmlFor="admin-display-name" className="text-xs font-medium">
                Admin display name
              </label>
              <Input
                id="admin-display-name"
                value={newDisplayName}
                onChange={(e) => setNewDisplayName(e.target.value)}
                placeholder="Platform Administrator"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="admin-email-update" className="text-xs font-medium">
                Admin email (Gmail or custom)
              </label>
              <Input
                id="admin-email-update"
                type="email"
                required
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="admin-new-password" className="text-xs font-medium">
                  New password (optional)
                </label>
                <Input
                  id="admin-new-password"
                  type={showPasswords ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min 10 chars + digits"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="admin-confirm-password" className="text-xs font-medium">
                  Confirm new password
                </label>
                <Input
                  id="admin-confirm-password"
                  type={showPasswords ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repeat password"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="admin-current-password" className="text-xs font-medium">
                  Current password (required)
                </label>
                <button
                  type="button"
                  onClick={() => setShowPasswords((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] text-[#57534E] hover:text-[#1C1917] dark:text-[#A8A29E]"
                >
                  {showPasswords ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  {showPasswords ? 'Hide' : 'Show'}
                </button>
              </div>
              <Input
                id="admin-current-password"
                type={showPasswords ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Enter current admin password"
              />
            </div>

            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              Update admin credentials
            </Button>
          </form>
        )}
      </div>

      <div className="rounded-lg border border-[#E4E0D8] bg-white p-6 space-y-4 dark:border-[#2E2D2A] dark:bg-[#181817]">
        <div>
          <h2 className="font-serif text-lg font-medium text-[#1C1917] dark:text-[#F5F5F4]">
            Active Admin Sessions
          </h2>
          <p className="mt-1 text-xs text-[#66615B] dark:text-[#A8A29E]">
            Server-side sessions stored as SHA-256 hashes. Revoke any session immediately.
          </p>
        </div>

        <div className="divide-y divide-[#E4E0D8] border-y border-[#E4E0D8] dark:divide-[#2E2D2A] dark:border-[#2E2D2A]">
          {activeSessions.length === 0 ? (
            <p className="py-6 text-xs text-[#66615B]">No active database sessions.</p>
          ) : (
            activeSessions.map((session) => (
              <div
                key={session.id}
                className="flex items-start justify-between gap-3 py-3 text-xs"
              >
                <div className="min-w-0 space-y-1">
                  <p className="font-medium text-[#1C1917] dark:text-[#F5F5F4] flex items-center gap-2">
                    <span className="truncate">{session.adminEmail}</span>
                    {session.isCurrent && (
                      <span className="inline-flex items-center gap-1 rounded bg-[#F0FDF4] px-1.5 py-0.5 text-[10px] font-medium text-[#166534] dark:bg-[#052E16]/50 dark:text-[#86EFAC]">
                        <CheckCircle2 className="h-3 w-3" />
                        Current
                      </span>
                    )}
                  </p>
                  <p className="truncate text-[#66615B] dark:text-[#A8A29E]">
                    {session.userAgent}
                  </p>
                  <p className="font-mono text-[11px] text-[#78716C] tabular-nums">
                    Started {formatDate(session.createdAt)} · Expires {formatDate(session.expiresAt)}
                  </p>
                </div>
                {!session.isCurrent && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={revokingId === session.id}
                    onClick={() => handleRevokeSession(session.id)}
                  >
                    {revokingId === session.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <LogOut className="h-3.5 w-3.5" />
                    )}
                    Revoke
                  </Button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
