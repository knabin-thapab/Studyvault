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

export interface SyncResult {
  ok: boolean;
  status?: number;
  error?: string;
}

interface AuthContextValue {
  firebaseUser: FirebaseUser | null;
  appUser: AppUserSummary | null;
  profile: AppProfile | null;
  stats: AppUserStats | null;
  loading: boolean;
  authError: string | null;
  refreshProfile: (forceRefresh?: boolean) => Promise<SyncResult>;
  retryAuth: () => Promise<SyncResult>;
  signOutUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  firebaseUser: null,
  appUser: null,
  profile: null,
  stats: null,
  loading: true,
  authError: null,
  refreshProfile: async () => ({ ok: false }),
  retryAuth: async () => ({ ok: false }),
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

  const inFlightRef = useRef<{
    id: number;
    uid: string;
    forced: boolean;
    promise: Promise<SyncResult>;
  } | null>(null);
  const reqSeqRef = useRef(0);
  const lastUidRef = useRef<string | null>(null);

  const fetchMe = useCallback(
    async (fbUser: FirebaseUser | null, forceTokenRefresh = false): Promise<SyncResult> => {
      if (!fbUser) {
        inFlightRef.current = null;
        lastUidRef.current = null;
        setAppUser(null);
        setProfile(null);
        setStats(null);
        setAuthError(null);
        return { ok: false, error: 'Not signed in.' };
      }

      if (
        inFlightRef.current &&
        inFlightRef.current.uid === fbUser.uid &&
        (!forceTokenRefresh || inFlightRef.current.forced)
      ) {
        return inFlightRef.current.promise;
      }

      const reqId = ++reqSeqRef.current;
      const request = (async (): Promise<SyncResult> => {
        setAuthError(null);
        const attempt = async (
          forceRefresh: boolean
        ): Promise<{ ok: boolean; status: number; message?: string }> => {
          const res = await authFetch('/api/me', { cache: 'no-store' }, true, forceRefresh);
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
          let result = await attempt(forceTokenRefresh);
          // Auto-retry once with a force-refreshed ID token on 401 or transient 5xx errors
          if (!result.ok && (result.status >= 500 || result.status === 401)) {
            await sleep(300);
            if (auth.currentUser?.uid === fbUser.uid) {
              result = await attempt(true);
            }
          }
          if (result.ok) {
            return { ok: true, status: result.status };
          }
          const finalError =
            result.message ?? 'Unable to verify your session. Please try again.';
          if (auth.currentUser?.uid === fbUser.uid) {
            if (result.status === 401 || result.status === 403) {
              setAppUser(null);
              setProfile(null);
              setStats(null);
            }
            setAuthError(finalError);
          }
          return { ok: false, status: result.status, error: finalError };
        } catch (error) {
          console.error('Failed to sync user profile:', error);
          const networkError =
            'Network error while syncing your account. Check your connection and retry.';
          if (auth.currentUser?.uid === fbUser.uid) {
            setAuthError(networkError);
          }
          return { ok: false, error: networkError };
        } finally {
          if (inFlightRef.current?.id === reqId) {
            inFlightRef.current = null;
          }
        }
      })();

      inFlightRef.current = {
        id: reqId,
        uid: fbUser.uid,
        forced: forceTokenRefresh,
        promise: request,
      };
      return request;
    },
    []
  );

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        // Avoid flashing "Sign in required" while syncing a newly signed-in Firebase user
        if (lastUidRef.current !== user.uid) {
          setLoading(true);
        }
        await fetchMe(user, false);
      } else {
        await fetchMe(null);
      }
      setLoading(false);
    });
    return () => unsubscribe();
  }, [fetchMe]);

  const refreshProfile = useCallback(
    async (forceRefresh = false): Promise<SyncResult> => {
      const current = auth.currentUser;
      if (!current) {
        return fetchMe(null);
      }
      if (lastUidRef.current !== current.uid) {
        setLoading(true);
      }
      const result = await fetchMe(current, forceRefresh);
      setLoading(false);
      return result;
    },
    [fetchMe]
  );

  const retryAuth = useCallback(async (): Promise<SyncResult> => {
    const current = auth.currentUser;
    if (!current) return { ok: false, error: 'Please sign in again.' };
    setLoading(true);
    const result = await fetchMe(current, true);
    setLoading(false);
    return result;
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
