import crypto from 'node:crypto';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { eq } from 'drizzle-orm';
import { adminAuth } from './firebase-admin.ts';
import { db } from '../db/index.ts';
import { profiles, users } from '../db/schema.ts';
import { isAdminBearerToken, verifyAdminSessionToken } from './admin-auth.ts';

export interface AuthenticatedContext {
  decoded: DecodedIdToken;
  user: typeof users.$inferSelect;
  profile: typeof profiles.$inferSelect | null;
  adminSessionId?: number;
  adminSource?: 'env' | 'database' | 'unclaimed' | 'firebase';
}

interface CachedTokenEntry {
  decoded: DecodedIdToken;
  expiresAtMs: number;
}

const TOKEN_CACHE_MAX = 200;
const TOKEN_CACHE_TTL_MS = 60_000;

declare global {
  var _studyvaultTokenCache: Map<string, CachedTokenEntry> | undefined;
}

function getTokenCache(): Map<string, CachedTokenEntry> {
  if (!globalThis._studyvaultTokenCache) {
    globalThis._studyvaultTokenCache = new Map();
  }
  return globalThis._studyvaultTokenCache;
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export async function verifyBearerRequest(
  req: Request
): Promise<DecodedIdToken | null> {
  const authHeader = req.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token || isAdminBearerToken(token)) {
    return null;
  }

  const cache = getTokenCache();
  const key = hashToken(token);
  const now = Date.now();
  const cached = cache.get(key);
  if (cached && cached.expiresAtMs > now) {
    return cached.decoded;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const expMs = decoded.exp ? decoded.exp * 1000 : now + TOKEN_CACHE_TTL_MS;
    const expiresAtMs = Math.min(now + TOKEN_CACHE_TTL_MS, expMs);
    if (expiresAtMs > now) {
      if (cache.size >= TOKEN_CACHE_MAX) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey) cache.delete(oldestKey);
      }
      cache.set(key, { decoded, expiresAtMs });
    }
    return decoded;
  } catch (error) {
    cache.delete(key);
    console.error('Error verifying Firebase ID token:', error);
    return null;
  }
}

function getConfiguredAdminEmails(): Set<string> {
  const raw = process.env['ADMIN_EMAILS'] ?? '';
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
}

export async function syncUserFromToken(
  decoded: DecodedIdToken
): Promise<AuthenticatedContext> {
  const email = (decoded.email ?? `${decoded.uid}@users.local`).toLowerCase();
  const displayName =
    (typeof decoded.name === 'string' && decoded.name.trim()) ||
    email.split('@')[0] ||
    'Student';
  const avatarUrl = typeof decoded.picture === 'string' ? decoded.picture : '';

  try {
    const joined = await db
      .select({
        user: users,
        profile: profiles,
      })
      .from(users)
      .leftJoin(profiles, eq(profiles.userId, users.id))
      .where(eq(users.uid, decoded.uid))
      .limit(1);

    let dbUser = joined[0]?.user;
    let profile: typeof profiles.$inferSelect | null = joined[0]?.profile ?? null;

    if (!dbUser) {
      // Only explicitly allowlisted ADMIN_EMAILS receive admin role via Firebase sign-in.
      // Regular users always start as 'student'.
      const configuredAdmins = getConfiguredAdminEmails();
      const shouldBeAdmin = configuredAdmins.has(email);

      const inserted = await db
        .insert(users)
        .values({
          uid: decoded.uid,
          email,
          role: shouldBeAdmin ? 'admin' : 'student',
        })
        .onConflictDoUpdate({
          target: users.uid,
          set: {
            email,
            updatedAt: new Date(),
          },
        })
        .returning();
      dbUser = inserted[0];
    } else if (dbUser.email !== email) {
      const updated = await db
        .update(users)
        .set({ email, updatedAt: new Date() })
        .where(eq(users.id, dbUser.id))
        .returning();
      dbUser = updated[0];
    }

    if (!profile) {
      const createdProfile = await db
        .insert(profiles)
        .values({
          userId: dbUser.id,
          displayName,
          avatarUrl,
        })
        .onConflictDoNothing()
        .returning();
      profile = createdProfile[0] ?? null;
      if (!profile) {
        const refetch = await db
          .select()
          .from(profiles)
          .where(eq(profiles.userId, dbUser.id))
          .limit(1);
        profile = refetch[0] ?? null;
      }
    }

    return { decoded, user: dbUser, profile };
  } catch (error) {
    console.error('Database user synchronization failed:', error);
    throw new Error('Unable to verify account right now.', { cause: error });
  }
}

export async function getOptionalAuthContext(
  req: Request
): Promise<AuthenticatedContext | null> {
  const decoded = await verifyBearerRequest(req);
  if (!decoded) return null;
  try {
    return await syncUserFromToken(decoded);
  } catch {
    return null;
  }
}

export async function requireAuthContext(
  req: Request
): Promise<
  | { ok: true; ctx: AuthenticatedContext }
  | { ok: false; status: number; error: string }
> {
  const decoded = await verifyBearerRequest(req);
  if (!decoded) {
    return { ok: false, status: 401, error: 'Authentication required.' };
  }
  try {
    const ctx = await syncUserFromToken(decoded);
    if (ctx.user.isSuspended) {
      return {
        ok: false,
        status: 403,
        error: 'This account has been suspended. Contact an administrator.',
      };
    }
    return { ok: true, ctx };
  } catch {
    return {
      ok: false,
      status: 500,
      error: 'Unable to load account details.',
    };
  }
}

export async function requireAdminContext(
  req: Request
): Promise<
  | { ok: true; ctx: AuthenticatedContext }
  | { ok: false; status: number; error: string }
> {
  const authHeader = req.headers.get('authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (isAdminBearerToken(token)) {
      try {
        const sessionCtx = await verifyAdminSessionToken(token);
        if (!sessionCtx) {
          return {
            ok: false,
            status: 401,
            error: 'Admin session expired or revoked. Please sign in again.',
          };
        }
        const nowSec = Math.floor(Date.now() / 1000);
        const syntheticDecoded: DecodedIdToken = {
          uid: sessionCtx.user.uid,
          sub: sessionCtx.user.uid,
          email: sessionCtx.email,
          email_verified: true,
          name: sessionCtx.displayName,
          aud: 'studyvault-admin',
          iss: 'studyvault-admin',
          auth_time: nowSec,
          iat: nowSec,
          exp: nowSec + 12 * 60 * 60,
          firebase: {
            identities: { email: [sessionCtx.email] },
            sign_in_provider: 'custom',
          },
        };

        return {
          ok: true,
          ctx: {
            decoded: syntheticDecoded,
            user: sessionCtx.user,
            profile: sessionCtx.profile,
            adminSessionId: sessionCtx.sessionId,
            adminSource: sessionCtx.source,
          },
        };
      } catch (error) {
        console.error('Admin session verification error:', error);
        return {
          ok: false,
          status: 500,
          error: 'Unable to verify admin session.',
        };
      }
    }
  }

  const authResult = await requireAuthContext(req);
  if (!authResult.ok) return authResult;
  if (authResult.ctx.user.role !== 'admin') {
    return {
      ok: false,
      status: 403,
      error: 'Administrator permission required.',
    };
  }
  return {
    ok: true,
    ctx: {
      ...authResult.ctx,
      adminSource: 'firebase',
    },
  };
}
