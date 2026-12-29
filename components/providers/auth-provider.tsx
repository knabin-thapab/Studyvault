'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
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
  refreshProfile: () => Promise<void>;
  signOutUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  firebaseUser: null,
  appUser: null,
  profile: null,
  stats: null,
  loading: true,
  refreshProfile: async () => {},
  signOutUser: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [appUser, setAppUser] = useState<AppUserSummary | null>(null);
  const [profile, setProfile] = useState<AppProfile | null>(null);
  const [stats, setStats] = useState<AppUserStats | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchMe = useCallback(async (fbUser: FirebaseUser | null) => {
    if (!fbUser) {
      setAppUser(null);
      setProfile(null);
      setStats(null);
      return;
    }
    try {
      const res = await authFetch('/api/me');
      if (res.ok) {
        const data = await res.json();
        setAppUser(data.user);
        setProfile(data.profile);
        setStats(data.stats);
      } else {
        setAppUser(null);
        setProfile(null);
        setStats(null);
      }
    } catch (error) {
      console.error('Failed to sync user profile:', error);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      await fetchMe(user);
      setLoading(false);
    });
    return () => unsubscribe();
  }, [fetchMe]);

  const refreshProfile = useCallback(async () => {
    await fetchMe(auth.currentUser);
  }, [fetchMe]);

  const signOutUser = useCallback(async () => {
    await logOut();
    setAppUser(null);
    setProfile(null);
    setStats(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        appUser,
        profile,
        stats,
        loading,
        refreshProfile,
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
