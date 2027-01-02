import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { adminAuth, type DecodedFirebaseIdToken as DecodedIdToken } from './firebase-admin.ts';
import { db, hasDatabaseConfig } from '../db/index.ts';
import { ensureDatabaseSchema } from '../db/bootstrap.ts';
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

class AccountSyncError extends Error {
  status: number;
  constructor(message: string, status = 500, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'AccountSyncError';
    this.status = status;
  }
}

function getErrorMeta(error: unknown): { code?: string; message: string } {
  const err = error as { code?: string; message?: string; cause?: { code?: string; message?: string } };
  const code = err?.code ?? err?.cause?.code;
  const message =
    typeof err?.message === 'string' && err.message
      ? err.message
      : typeof err?.cause?.message === 'string'
      ? err.cause.message
      : 'Unknown error';
  return { code, message };
}

function getFriendlyDbSyncError(error: unknown): string {
  if (!hasDatabaseConfig()) {
    return 'DATABASE_URL is not configured on this server. Add it in Vercel Environment Variables and redeploy.';
  }
  const { code, message } = getErrorMeta(error);
  const lower = message.toLowerCase();

  if (code === '42P01' || lower.includes('relation') && lower.includes('does not exist')) {
    return 'Database tables are missing. Push the schema to your Vercel PostgreSQL database and retry.';
  }
  if (code === '42703' || lower.includes('column') && lower.includes('does not exist')) {
    return 'Database schema is out of date. Run schema push against your PostgreSQL database and retry.';
  }
  if (code === '28P01' || lower.includes('password authentication failed')) {
    return 'Database password authentication failed. Verify DATABASE_URL in Vercel Environment Variables.';
  }
  if (
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND' ||
    code === 'ETIMEDOUT' ||
    code === 'ECONNRESET' ||
    lower.includes('timeout') ||
    lower.includes('connection terminated')
  ) {
    return 'Could not connect to PostgreSQL. Verify DATABASE_URL and that your database allows external connections.';
  }
  if (
    code === 'DEPTH_ZERO_SELF_SIGNED_CERT' ||
    code === 'SELF_SIGNED_CERT_IN_CHAIN' ||
    code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' ||
    lower.includes('ssl')
  ) {
    return 'Database SSL handshake failed. Check the sslmode setting in your DATABASE_URL.';
  }
  if (code === '3D000' || lower.includes('database') && lower.includes('does not exist')) {
    return 'The target database in DATABASE_URL does not exist.';
  }
  return 'Database is temporarily unavailable while syncing your account. Please retry.';
}

function isUniqueEmailViolation(error: unknown): boolean {
  const err = error as { code?: string; constraint?: string; message?: string; cause?: { code?: string; constraint?: string; message?: string } };
  const code = err?.code ?? err?.cause?.code;
  const constraint = err?.constraint ?? err?.cause?.constraint ?? '';
  const message = err?.message ?? err?.cause?.message ?? '';
  return code === '23505' && (constraint.includes('email') || message.includes('email'));
}

export async function verifyBearerRequestDetailed(
  req: Request
): Promise<
  | { ok: true; decoded: DecodedIdToken }
  | { ok: false; status: number; error: string }
> {
  const authHeader = req.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { ok: false, status: 401, error: 'Authentication required.' };
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token || isAdminBearerToken(token)) {
    return { ok: false, status: 401, error: 'Authentication required.' };
  }

  const cache = getTokenCache();
  const key = hashToken(token);
  const now = Date.now();
  const cached = cache.get(key);
  if (cached && cached.expiresAtMs > now) {
    return { ok: true, decoded: cached.decoded };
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
    return { ok: true, decoded };
  } catch (error) {
    cache.delete(key);
    const meta = getErrorMeta(error);
    console.error('Error verifying Firebase ID token:', meta);
    if (meta.code === 'auth/id-token-expired') {
      return {
        ok: false,
        status: 401,
        error: 'Your sign-in session expired. Please try again.',
      };
    }
    if (meta.code === 'auth/id-token-revoked') {
      return {
        ok: false,
        status: 401,
        error: 'Your session was revoked. Please sign in again.',
      };
    }
    return {
      ok: false,
      status: 401,
      error: 'Could not verify your sign-in token. Please sign out and sign in again.',
    };
  }
}

export async function verifyBearerRequest(
  req: Request
): Promise<DecodedIdToken | null> {
  const result = await verifyBearerRequestDetailed(req);
  return result.ok ? result.decoded : null;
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

const DEFAULT_OWNER_STORAGE_QUOTA_BYTES = 5_368_709_120; // 5 GB

function getConfiguredOwnerEmails(): Set<string> {
  const raw = process.env['OWNER_EMAILS'] ?? '';
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
}

function getConfiguredOwnerStorageQuotaBytes(): number {
  const raw = (process.env['OWNER_STORAGE_QUOTA_BYTES'] ?? '').trim();
  if (!raw) return DEFAULT_OWNER_STORAGE_QUOTA_BYTES;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    return DEFAULT_OWNER_STORAGE_QUOTA_BYTES;
  }
  return parsed;
}

async function reconcileExistingEmailUser(
  decoded: DecodedIdToken,
  email: string
): Promise<typeof users.$inferSelect | null> {
  const existingByEmail = await db
    .select()
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  const match = existingByEmail[0];
  if (!match) return null;

  if (match.uid === decoded.uid) {
    return match;
  }

  // Only re-link an existing email record when Firebase confirms the email is verified.
  if (decoded.email_verified === true) {
    const relinked = await db
      .update(users)
      .set({
        uid: decoded.uid,
        updatedAt: new Date(),
      })
      .where(eq(users.id, match.id))
      .returning();
    return relinked[0] ?? match;
  }

  throw new AccountSyncError(
    'An account with this email already exists. Verify your email or sign in with your original method.',
    409
  );
}

function isMissingTableError(error: unknown): boolean {
  const { code, message } = getErrorMeta(error);
  const lower = message.toLowerCase();
  return code === '42P01' || (lower.includes('relation') && lower.includes('does not exist'));
}

export async function syncUserFromToken(
  decoded: DecodedIdToken,
  _retriedSchema = false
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

      try {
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
      } catch (insertError) {
        if (isUniqueEmailViolation(insertError)) {
          const reconciled = await reconcileExistingEmailUser(decoded, email);
          if (reconciled) {
            dbUser = reconciled;
          } else {
            throw insertError;
          }
        } else {
          throw insertError;
        }
      }
    } else if (dbUser.email !== email) {
      try {
        const updated = await db
          .update(users)
          .set({ email, updatedAt: new Date() })
          .where(eq(users.id, dbUser.id))
          .returning();
        dbUser = updated[0];
      } catch (updateError) {
        if (isUniqueEmailViolation(updateError)) {
          // Keep existing user row rather than failing sign-in on duplicate email update.
          console.warn('Skipped email update due to duplicate email conflict:', {
            userId: dbUser.id,
          });
        } else {
          throw updateError;
        }
      }
    }

    if (decoded.email_verified === true && dbUser) {
      const configuredOwners = getConfiguredOwnerEmails();
      if (configuredOwners.has(email)) {
        const ownerQuotaBytes = getConfiguredOwnerStorageQuotaBytes();
        if (dbUser.storageQuotaBytes < ownerQuotaBytes) {
          const upgraded = await db
            .update(users)
            .set({
              storageQuotaBytes: ownerQuotaBytes,
              updatedAt: new Date(),
            })
            .where(eq(users.id, dbUser.id))
            .returning();
          dbUser = upgraded[0] ?? dbUser;
        }
      }
    }

    if (!profile) {
      const refetchExisting = await db
        .select()
        .from(profiles)
        .where(eq(profiles.userId, dbUser.id))
        .limit(1);
      profile = refetchExisting[0] ?? null;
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
    if (error instanceof AccountSyncError) {
      throw error;
    }
    if (!_retriedSchema && isMissingTableError(error)) {
      try {
        await ensureDatabaseSchema(true);
        return await syncUserFromToken(decoded, true);
      } catch (bootstrapError) {
        console.error('Automatic schema bootstrap failed:', getErrorMeta(bootstrapError));
      }
    }
    console.error('Database user synchronization failed:', getErrorMeta(error));
    throw new AccountSyncError(
      getFriendlyDbSyncError(error),
      500,
      { cause: error }
    );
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
  const verified = await verifyBearerRequestDetailed(req);
  if (!verified.ok) {
    return verified;
  }
  try {
    const ctx = await syncUserFromToken(verified.decoded);
    if (ctx.user.isSuspended) {
      return {
        ok: false,
        status: 403,
        error: 'This account has been suspended. Contact an administrator.',
      };
    }
    return { ok: true, ctx };
  } catch (error) {
    if (error instanceof AccountSyncError) {
      return {
        ok: false,
        status: error.status,
        error: error.message,
      };
    }
    return {
      ok: false,
      status: 500,
      error: 'Unable to load account details. Please retry.',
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
