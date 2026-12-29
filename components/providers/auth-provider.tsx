'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { auth, authFetch, logOut } from '../../src/lib/firebase';

export interface AppUserSummary {
  id: number;
  uid: string;
  email: string;
  role: 'student' | 'admin';
  isSuspended: boolean;
  storageQuotaBytes: number;
  storageUsedBytes: number;
  emailVerified: boolean;
  createdAt: string;
}

export interface AppProfile {
  id: number;
  userId: number;
  displayName: string;
  university: string;
  department: string;
  semester: string;
  bio: string;
  avatarUrl: string;
  themePreference: string;
}

export interface AppUserStats {
  totalUploads: number;
  privateDocuments: number;
  publicDocuments: number;
  unlistedDocuments: number;
  favoritesCount: number;
}

interface AuthContextValue {
  firebaseUser: FirebaseUser | null;
  appUser: AppUserSummary | null;
  profile: AppProfile | null;
  stats: AppUserStats | null;
  loading: boolean;
  authError: string | null;
  refreshProfile: () => Promise<boolean>;
  retryAuth: () => Promise<boolean>;
  signOutUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  firebaseUser: null,
  appUser: null,
  profile: null,
  stats: null,
  loading: true,
  authError: null,
  refreshProfile: async () => false,
  retryAuth: async () => false,
  signOutUser: async () => {},
});

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [appUser, setAppUser] = useState<AppUserSummary | null>(null);
  const [profile, setProfile] = useState<AppProfile | null>(null);
  const [stats, setStats] = useState<AppUserStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const inFlightRef = useRef<{ uid: string; promise: Promise<boolean> } | null>(null);
  const lastUidRef = useRef<string | null>(null);

  const fetchMe = useCallback(async (fbUser: FirebaseUser | null): Promise<boolean> => {
    if (!fbUser) {
      inFlightRef.current = null;
      lastUidRef.current = null;
      setAppUser(null);
      setProfile(null);
      setStats(null);
      setAuthError(null);
      return false;
    }

    if (inFlightRef.current && inFlightRef.current.uid === fbUser.uid) {
      return inFlightRef.current.promise;
    }

    const request = (async (): Promise<boolean> => {
      setAuthError(null);
      const attempt = async (): Promise<{ ok: boolean; status: number; message?: string }> => {
        const res = await authFetch('/api/me');
        if (res.ok) {
          const data = await res.json();
          if (auth.currentUser?.uid === fbUser.uid) {
            setAppUser(data.user);
            setProfile(data.profile);
            setStats(data.stats);
            setAuthError(null);
            lastUidRef.current = fbUser.uid;
          }
          return { ok: true, status: res.status };
        }
        let message = 'Unable to load your account right now.';
        try {
          const errData = await res.json();
          if (errData?.error) message = String(errData.error);
        } catch {
          // ignore non-JSON body
        }
        return { ok: false, status: res.status, message };
      };

      try {
        let result = await attempt();
        // Auto-retry once on transient server/token timing hiccups
        if (!result.ok && (result.status >= 500 || result.status === 401)) {
          await sleep(350);
          if (auth.currentUser?.uid === fbUser.uid) {
            result = await attempt();
          }
        }
        if (result.ok) {
          return true;
        }
        if (auth.currentUser?.uid === fbUser.uid) {
          if (result.status === 401 || result.status === 403) {
            setAppUser(null);
            setProfile(null);
            setStats(null);
          }
          setAuthError(result.message ?? 'Unable to verify your session. Please try again.');
        }
        return false;
      } catch (error) {
        console.error('Failed to sync user profile:', error);
        if (auth.currentUser?.uid === fbUser.uid) {
          setAuthError('Network error while loading your account. Please retry.');
        }
        return false;
      } finally {
        if (inFlightRef.current?.uid === fbUser.uid) {
          inFlightRef.current = null;
        }
      }
    })();

    inFlightRef.current = { uid: fbUser.uid, promise: request };
    return request;
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        // Avoid flashing "Sign in required" while syncing a newly signed-in Firebase user
        if (lastUidRef.current !== user.uid) {
          setLoading(true);
        }
        await fetchMe(user);
      } else {
        await fetchMe(null);
      }
      setLoading(false);
    });
    return () => unsubscribe();
  }, [fetchMe]);

  const refreshProfile = useCallback(async () => {
    const current = auth.currentUser;
    if (!current) {
      await fetchMe(null);
      return false;
    }
    if (lastUidRef.current !== current.uid) {
      setLoading(true);
    }
    const ok = await fetchMe(current);
    setLoading(false);
    return ok;
  }, [fetchMe]);

  const retryAuth = useCallback(async () => {
    const current = auth.currentUser;
    if (!current) return false;
    setLoading(true);
    const ok = await fetchMe(current);
    setLoading(false);
    return ok;
  }, [fetchMe]);

  const signOutUser = useCallback(async () => {
    inFlightRef.current = null;
    lastUidRef.current = null;
    await logOut();
    setAppUser(null);
    setProfile(null);
    setStats(null);
    setAuthError(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        appUser,
        profile,
        stats,
        loading,
        authError,
        refreshProfile,
        retryAuth,
        signOutUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
