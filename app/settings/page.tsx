'use client';

import { useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { toast } from 'sonner';
import { AppShell } from '../../components/layout/app-shell';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { useTheme } from '../../components/providers/theme-provider';
import { useAuth } from '../../components/providers/auth-provider';
import { auth, updatePassword } from '../../src/lib/firebase';
import { formatBytes } from '../../src/lib/format';

export default function SettingsPage() {
  const { theme, setTheme } = useTheme();
  const { appUser, signOutUser } = useAuth();
  const [newPassword, setNewPassword] = useState('');
  const [updatingPw, setUpdatingPw] = useState(false);

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser) return;
    if (newPassword.length < 8) {
      toast.error('Password must be at least 8 characters.');
      return;
    }
    setUpdatingPw(true);
    try {
      await updatePassword(auth.currentUser, newPassword);
      setNewPassword('');
      toast.success('Password updated.');
    } catch {
      toast.error(
        'Password update requires a recent email/password sign-in. Google-authenticated accounts manage passwords in Google.'
      );
    } finally {
      setUpdatingPw(false);
    }
  };

  return (
    <AppShell title="Settings" breadcrumb="Account / Settings">
      <div className="max-w-2xl space-y-6">
        <section className="rounded-lg border border-[#E4E0D8] bg-white p-6 space-y-4 dark:border-[#2E2D2A] dark:bg-[#181817]">
          <h2 className="font-serif text-lg font-medium">Appearance</h2>
          <div className="flex gap-3">
            <Button
              variant={theme === 'light' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setTheme('light')}
            >
              <Sun className="h-4 w-4" />
              Light mode
            </Button>
            <Button
              variant={theme === 'dark' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setTheme('dark')}
            >
              <Moon className="h-4 w-4" />
              Dark mode
            </Button>
          </div>
        </section>

        {appUser && (
          <section className="rounded-lg border border-[#E4E0D8] bg-white p-6 space-y-3 dark:border-[#2E2D2A] dark:bg-[#181817]">
            <h2 className="font-serif text-lg font-medium">Vault Storage</h2>
            <p className="text-sm font-mono tabular-nums text-[#57534E] dark:text-[#A8A29E]">
              {formatBytes(appUser.storageUsedBytes)} used of {formatBytes(appUser.storageQuotaBytes)} quota
            </p>
            <div className="h-2 w-full rounded-full bg-[#F2F0EB] dark:bg-[#222220] overflow-hidden">
              <div
                className="h-full bg-[#1E3A8A] dark:bg-[#3B82F6]"
                style={{
                  width: `${Math.min(
                    100,
                    Math.round((appUser.storageUsedBytes / Math.max(1, appUser.storageQuotaBytes)) * 100)
                  )}%`,
                }}
              />
            </div>
          </section>
        )}

        <section className="rounded-lg border border-[#E4E0D8] bg-white p-6 space-y-4 dark:border-[#2E2D2A] dark:bg-[#181817]">
          <h2 className="font-serif text-lg font-medium">Change Password</h2>
          <form onSubmit={handlePasswordChange} className="flex flex-col sm:flex-row gap-3">
            <Input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password (min. 8 characters)"
              minLength={8}
              required
            />
            <Button type="submit" disabled={updatingPw}>
              Update password
            </Button>
          </form>
        </section>

        <section className="rounded-lg border border-[#E4E0D8] bg-white p-6 flex items-center justify-between dark:border-[#2E2D2A] dark:bg-[#181817]">
          <div>
            <h2 className="font-serif text-lg font-medium">Session</h2>
            <p className="text-xs text-[#66615B] dark:text-[#A8A29E]">
              Sign out of StudyVault on this browser.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => signOutUser()}>
            Sign out
          </Button>
        </section>
      </div>
    </AppShell>
  );
}
