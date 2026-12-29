'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../providers/auth-provider';

export function HomeAuthRedirect() {
  const router = useRouter();
  const { firebaseUser, appUser, loading } = useAuth();

  useEffect(() => {
    if (!loading && appUser) {
      router.replace('/dashboard');
    }
  }, [appUser, loading, router]);

  if (!appUser && !(firebaseUser && loading)) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-[120] flex flex-col items-center justify-center gap-3 bg-[#FAF9F6] dark:bg-[#111110]"
      aria-live="polite"
    >
      <Loader2 className="h-6 w-6 animate-spin text-[#1E3A8A] dark:text-[#60A5FA]" />
      <p className="text-sm font-medium text-[#57534E] dark:text-[#A8A29E]">
        Opening your dashboard…
      </p>
    </div>
  );
}
