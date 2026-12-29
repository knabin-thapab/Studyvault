'use client';

import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { AppShell } from '../../components/layout/app-shell';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { useAuth } from '../../components/providers/auth-provider';
import { auth, authFetch, sendEmailVerification } from '../../src/lib/firebase';
import { formatDate } from '../../src/lib/format';

export default function ProfilePage() {
  const { appUser, profile, stats, refreshProfile } = useAuth();
  const [displayName, setDisplayName] = useState('');
  const [university, setUniversity] = useState('');
  const [department, setDepartment] = useState('');
  const [semester, setSemester] = useState('');
  const [bio, setBio] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (profile) {
      queueMicrotask(() => {
        setDisplayName(profile.displayName || '');
        setUniversity(profile.university || '');
        setDepartment(profile.department || '');
        setSemester(profile.semester || '');
        setBio(profile.bio || '');
      });
    }
  }, [profile]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await authFetch('/api/me', {
        method: 'PATCH',
        body: JSON.stringify({ displayName, university, department, semester, bio }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Could not update profile.');
        return;
      }
      await refreshProfile();
      toast.success('Profile saved.');
    } catch {
      toast.error('Failed to save profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleResendVerification = async () => {
    if (!auth.currentUser) return;
    try {
      await sendEmailVerification(auth.currentUser);
      toast.success('Verification email sent.');
    } catch {
      toast.error('Unable to send verification email right now.');
    }
  };

  return (
    <AppShell title="User Profile" breadcrumb="Account / Profile">
      <div className="max-w-2xl space-y-8">
        {appUser && (
          <div className="grid grid-cols-2 sm:grid-cols-4 divide-x divide-[#E4E0D8] rounded-lg border border-[#E4E0D8] bg-white dark:divide-[#2E2D2A] dark:border-[#2E2D2A] dark:bg-[#181817]">
            <div className="p-4">
              <p className="text-xs text-[#66615B]">Role</p>
              <p className="mt-1 font-medium capitalize text-sm">{appUser.role}</p>
            </div>
            <div className="p-4">
              <p className="text-xs text-[#66615B]">Uploads</p>
              <p className="mt-1 font-mono text-sm tabular-nums">{stats?.totalUploads ?? 0}</p>
            </div>
            <div className="p-4">
              <p className="text-xs text-[#66615B]">Favorites</p>
              <p className="mt-1 font-mono text-sm tabular-nums">{stats?.favoritesCount ?? 0}</p>
            </div>
            <div className="p-4">
              <p className="text-xs text-[#66615B]">Joined</p>
              <p className="mt-1 font-mono text-xs tabular-nums">{formatDate(appUser.createdAt)}</p>
            </div>
          </div>
        )}

        {appUser && !appUser.emailVerified && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-xs text-[#92400E] dark:border-[#78350F] dark:bg-[#451A03]/40 dark:text-[#FCD34D]">
            <span>Your email address is not yet verified.</span>
            <Button variant="outline" size="sm" onClick={handleResendVerification}>
              Resend verification
            </Button>
          </div>
        )}

        <form
          onSubmit={handleSave}
          className="space-y-5 rounded-lg border border-[#E4E0D8] bg-white p-6 dark:border-[#2E2D2A] dark:bg-[#181817]"
        >
          <div className="space-y-1.5">
            <label className="text-xs font-medium">Display name</label>
            <Input
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium">Account email</label>
            <Input value={appUser?.email ?? ''} disabled />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium">University / College</label>
              <Input
                value={university}
                onChange={(e) => setUniversity(e.target.value)}
                placeholder="e.g. NUS"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Department</label>
              <Input
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="e.g. Computer Science"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium">Current semester</label>
            <Input
              value={semester}
              onChange={(e) => setSemester(e.target.value)}
              placeholder="e.g. Semester 5"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium">Bio</label>
            <textarea
              rows={3}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="w-full rounded-md border border-[#E4E0D8] bg-white p-3 text-sm dark:border-[#2E2D2A] dark:bg-[#111110]"
            />
          </div>
          <Button type="submit" disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Save profile
          </Button>
        </form>
      </div>
    </AppShell>
  );
}
